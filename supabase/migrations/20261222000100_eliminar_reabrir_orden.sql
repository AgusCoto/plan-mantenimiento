-- Órdenes de trabajo mal cerradas: el jefe de mantenimiento puede
--   · reabrirlas: la ficha de cierre pasa a ser una ficha común (sin firma) y la orden vuelve a «en curso»;
--   · eliminarlas: se borra la orden con sus fichas, fotos, firma y costos. Los repuestos que usó vuelven al
--     stock (queda un ajuste con la nota) y, si venía de un reporte de falla, el reporte vuelve a la bandeja.
-- Las dos piden confirmar: reabrir, con el motivo; eliminar, con el número de la orden.

-- Única excepción a «no se borra» además de los datos de ejemplo: eliminar_orden()
create or replace function public.no_se_borra() returns trigger
language plpgsql as $$
begin
  -- borrar_datos_ejemplo(), que corre desde el SQL Editor (sin usuario de la app)
  if auth.uid() is null and current_setting('planta.borrar_ejemplo', true) = '1' then return old; end if;
  -- eliminar_usuario(): solo el usuario que se está eliminando
  if tg_table_name = 'usuarios' and current_setting('planta.borrar_usuario', true) = old.id::text then return old; end if;
  -- eliminar_orden(): la orden y lo que cuelga de ella
  if current_setting('planta.eliminar_orden', true) = '1' and tg_table_name in ('ordenes','mediciones','analisis_falla') then return old; end if;
  raise exception 'Los registros de % no se borran: se dan de baja o se desactivan.', tg_table_name using errcode = '42501';
end $$;

-- Los movimientos de stock de una orden eliminada quedan en el historial sin orden (con la nota).
-- La regla «consumo y devolución llevan orden» pasa a controlarse al cargarlos.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.movimientos_stock'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%orden_id IS NOT NULL%'
  loop
    execute format('alter table public.movimientos_stock drop constraint %I', c);
  end loop;
end $$;
create or replace function public.movimiento_con_orden() returns trigger
language plpgsql as $$
begin
  if new.tipo in ('consumo','devolucion') and new.orden_id is null then
    raise exception 'El consumo y la devolución de repuestos se cargan en una orden de trabajo.';
  end if;
  return new;
end $$;
drop trigger if exists a_con_orden on public.movimientos_stock;
create trigger a_con_orden before insert on public.movimientos_stock for each row execute function public.movimiento_con_orden();

-- Reabrir una orden terminada, verificada o cerrada
create or replace function public.reabrir_orden(p_orden uuid, p_motivo text) returns text[]
language plpgsql security definer set search_path = public as $$
declare o public.ordenes; rutas text[];
begin
  if not public.es('jefe') then perform public._error('Solo el jefe de mantenimiento puede reabrir una orden.'); end if;
  select * into o from public.ordenes where id = p_orden for update;
  if o.id is null or not public.veo_equipo(o.equipo_id) then perform public._error('No existe la orden o no tenés acceso.'); end if;
  if o.estado not in ('terminada','verificada','cerrada') then perform public._error('Solo se reabre una orden terminada o cerrada.'); end if;
  if coalesce(btrim(p_motivo), '') = '' then perform public._error('Indicá por qué se reabre.'); end if;
  perform public._transicion(); perform public._aprueba(auth.uid());
  select coalesce(array_agg(firma_ruta), '{}') into rutas from public.fichas where orden_id = p_orden and es_cierre and firma_ruta is not null;
  update public.fichas
     set es_cierre = false, supervisor_nombre = null, firma_ruta = null,
         trabajo = trabajo || E'\n[Cierre anulado el ' || to_char(now() at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY') || ': ' || btrim(p_motivo) || ']'
   where orden_id = p_orden and es_cierre;
  update public.ordenes set estado = 'en_curso', terminada_en = null, cerrada_en = null where id = p_orden;
  return rutas;
end $$;

-- Eliminar una orden con todo lo que se cargó en ella
create or replace function public.eliminar_orden(p_orden uuid, p_numero int) returns text[]
language plpgsql security definer set search_path = public as $$
declare o public.ordenes; rutas text[]; m record; r public.repuestos; ot text;
begin
  if not public.es('jefe') then perform public._error('Solo el jefe de mantenimiento puede eliminar una orden.'); end if;
  select * into o from public.ordenes where id = p_orden for update;
  if o.id is null or not public.veo_equipo(o.equipo_id) then perform public._error('No existe la orden o no tenés acceso.'); end if;
  if p_numero is distinct from o.numero then perform public._error('El número no coincide con el de la orden.'); end if;
  ot := 'OT-' || lpad(o.numero::text, 4, '0');
  perform set_config('planta.eliminar_orden', '1', true);
  perform public._transicion(); perform public._aprueba(auth.uid());

  -- Los repuestos que usó vuelven al stock (ajuste al stock actual + lo usado)
  for m in select repuesto_id, sum(case tipo when 'consumo' then cantidad else -cantidad end) as neto
             from public.movimientos_stock where orden_id = p_orden and tipo in ('consumo','devolucion') group by repuesto_id loop
    if m.neto > 0 then
      select * into r from public.repuestos where id = m.repuesto_id;
      insert into public.movimientos_stock (repuesto_id, tipo, cantidad, nota)
      values (m.repuesto_id, 'ajuste', r.stock + m.neto,
              'Vuelven ' || trim(to_char(m.neto, 'FM999999990.###')) || ' ' || r.unidad || ' al stock: se eliminó la ' || ot);
    end if;
  end loop;
  update public.movimientos_stock set nota = concat_ws(' · ', nota, 'de la ' || ot || ' (eliminada)') where orden_id = p_orden;

  -- Archivos (los borra la app después) y registros
  select coalesce(array_agg(ruta), '{}') into rutas from public.adjuntos
   where (tabla = 'fichas' and registro_id in (select id from public.fichas where orden_id = p_orden))
      or (tabla = 'costos_orden' and registro_id in (select id from public.costos_orden where orden_id = p_orden));
  rutas := rutas || coalesce((select array_agg(firma_ruta) from public.fichas where orden_id = p_orden and firma_ruta is not null), '{}');
  delete from public.adjuntos
   where (tabla = 'fichas' and registro_id in (select id from public.fichas where orden_id = p_orden))
      or (tabla = 'costos_orden' and registro_id in (select id from public.costos_orden where orden_id = p_orden));
  delete from public.fichas where orden_id = p_orden;
  delete from public.costos_orden where orden_id = p_orden;
  update public.pedidos_compra set orden_id = null where orden_id = p_orden;
  update public.reportes_falla set estado = 'nuevo', orden_id = null where orden_id = p_orden;
  delete from public.avisos where url like '%' || p_orden::text || '%';
  if o.estado not in ('terminada','verificada','cerrada','anulada') then perform public._liberar_equipo(o.equipo_id, o.id); end if;
  delete from public.ordenes where id = p_orden;
  return rutas;
end $$;

revoke all on function public.reabrir_orden(uuid, text) from public, anon;
revoke all on function public.eliminar_orden(uuid, int) from public, anon;
grant execute on function public.reabrir_orden(uuid, text) to authenticated;
grant execute on function public.eliminar_orden(uuid, int) to authenticated;
