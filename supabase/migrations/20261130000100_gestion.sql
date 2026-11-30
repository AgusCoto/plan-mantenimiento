-- =====================================================================
-- App de mantenimiento · 17 · Gestión del mantenimiento: anticiparse a las fallas (30/11/2026)
--   1. Checklists con mediciones: cada tarea preventiva tiene sus pasos (tildar o medir, con rango
--      aceptable). Lo que sale de rango crea sola una orden correctiva (o un reporte, si lo carga
--      el operario en el checklist de inicio de turno).
--   2. Órdenes preventivas automáticas (todos los días, al pasar a «próxima») y programación semanal
--      (día programado de cada orden y horas estimadas de cada tarea).
--   3. Stock de repuestos: mínimo, punto de pedido, movimientos, consumo desde la orden (suma el
--      costo a la orden) y kit de repuestos por tarea preventiva.
--   4. Aprender de las fallas: aviso de falla repetida, análisis de causa raíz (5 porqués) y
--      «¿se podía prevenir?» en la ficha de cierre.
--   5. Checklist de inicio de turno del operario (por tipo de equipo) y lectura del horómetro.
--   6. Plantillas de plan por tipo de equipo (se aplican a todos los equipos de ese tipo y a los nuevos).
--   7. Vencimientos legales y de seguridad (matafuegos, puesta a tierra, recipientes a presión…).
--   8. Procedimiento de bloqueo de energías de cada equipo (se muestra en la orden y se confirma en la ficha).
-- Se puede correr más de una vez.
-- =====================================================================

-- ---------- Columnas nuevas ----------
alter table public.preventivos add column if not exists pasos jsonb not null default '[]';
alter table public.preventivos add column if not exists kit jsonb not null default '[]';
alter table public.preventivos add column if not exists horas_estimadas numeric(7,2);
alter table public.preventivos add column if not exists plantilla_id uuid;
alter table public.ordenes add column if not exists programada date;          -- día en que se programó hacerla
alter table public.fichas add column if not exists prevenible text;           -- ficha de cierre: ¿se podía prevenir?
alter table public.fichas add column if not exists bloqueo_verificado boolean; -- confirmó el bloqueo de energías
alter table public.equipos add column if not exists bloqueo jsonb;            -- {energias:[{tipo,punto,como}], epp, notas}
alter table public.tipos_equipo add column if not exists checklist_turno jsonb not null default '[]';
alter table public.pedidos_compra add column if not exists repuesto_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'preventivos_pasos_lista') then
    alter table public.preventivos add constraint preventivos_pasos_lista check (jsonb_typeof(pasos) = 'array' and jsonb_typeof(kit) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'preventivos_horas_est_rango') then
    alter table public.preventivos add constraint preventivos_horas_est_rango check (horas_estimadas is null or horas_estimadas between 0 and 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'fichas_prevenible_valor') then
    alter table public.fichas add constraint fichas_prevenible_valor check (prevenible is null or prevenible in ('si','no','no_se'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'tipos_checklist_lista') then
    alter table public.tipos_equipo add constraint tipos_checklist_lista check (jsonb_typeof(checklist_turno) = 'array');
  end if;
end $$;

-- ---------- Parámetros ----------
insert into public.config (clave, valor) values
  ('prev_auto', 'true'),               -- generar solas las órdenes preventivas cuando la tarea pasa a «próxima»
  ('falla_repetida_n', '3'),           -- cuántas correctivas en el período cuentan como falla repetida
  ('falla_repetida_dias', '90'),
  ('plantillas_auto', 'true')          -- al dar de alta un equipo, sumarle las tareas de las plantillas de su tipo
on conflict (clave) do nothing;

-- =====================================================================
-- 1. Mediciones y puntos de control (de preventivos y del checklist de inicio de turno)
-- =====================================================================
create table if not exists public.mediciones (
  id               uuid primary key default gen_random_uuid(),
  equipo_id        uuid not null references public.equipos(id) on delete cascade,
  orden_id         uuid references public.ordenes(id) on delete cascade,
  preventivo_id    uuid references public.preventivos(id) on delete set null,
  origen           text not null check (origen in ('preventivo','turno','inspeccion')),
  paso             text not null check (length(btrim(paso)) between 1 and 200),
  tipo             text not null check (tipo in ('check','medicion')),
  valor            numeric(14,3),
  ok               boolean,                    -- punto de control: true = bien, false = con problema
  unidad           text,
  minimo           numeric(14,3),
  maximo           numeric(14,3),
  fuera_rango      boolean not null default false,
  nota             text,
  alarma_orden_id  uuid references public.ordenes(id) on delete set null,
  alarma_reporte_id uuid references public.reportes_falla(id) on delete set null,
  hecho_en         timestamptz not null default now(),
  ejemplo          boolean not null default false,
  check (tipo = 'check' and ok is not null or tipo = 'medicion' and valor is not null)
);
select public._control('public.mediciones');
create index if not exists mediciones_equipo on public.mediciones (equipo_id, hecho_en desc);
create index if not exists mediciones_orden on public.mediciones (orden_id);
drop trigger if exists no_borrar on public.mediciones;
create trigger no_borrar before delete on public.mediciones for each row execute function public.no_se_borra();

alter table public.mediciones enable row level security;
select public._politica('ver', 'mediciones', 'select',
  'creado_por = auth.uid() or (public.es(''jefe'',''encargado'',''tecnico'',''direccion'') and public.veo_equipo(equipo_id))');
select public._politica('crear', 'mediciones', 'insert', null,
  'public.veo_equipo(equipo_id) and case when origen = ''turno'' then public.activo() and orden_id is null
     else public.es_mantenimiento() and (orden_id is null or public.trabajo_en(orden_id)) end');

create or replace function public.medicion_nueva() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.ordenes;
begin
  if new.orden_id is not null then
    select * into o from public.ordenes where id = new.orden_id;
    if o.equipo_id <> new.equipo_id then raise exception 'La medición no corresponde al equipo de la orden.'; end if;
    new.preventivo_id := coalesce(new.preventivo_id, o.preventivo_id);
  end if;
  if new.tipo = 'check' then new.valor := null; end if;
  new.fuera_rango := case when new.tipo = 'check' then not new.ok
    else (new.minimo is not null and new.valor < new.minimo) or (new.maximo is not null and new.valor > new.maximo) end;
  if auth.uid() is not null then new.alarma_orden_id := null; new.alarma_reporte_id := null; end if;
  return new;
end $$;
drop trigger if exists b_medicion on public.mediciones;
create trigger b_medicion before insert on public.mediciones for each row execute function public.medicion_nueva();

-- Lo que sale de rango: orden correctiva (mantenimiento) o reporte de falla (checklist del operario).
-- No se duplica: si el mismo punto ya tiene una orden o un reporte abierto en ese equipo, se usa ese.
create or replace function public.medicion_alarma() returns trigger
language plpgsql security definer set search_path = public as $$
declare e public.equipos; v_titulo text; detalle text; oid uuid; rid uuid; falla text;
begin
  if not new.fuera_rango or public._sin_avisos() then return null; end if;
  select * into e from public.equipos where id = new.equipo_id;
  if e.estado = 'baja' then return null; end if;
  v_titulo := left(case when new.tipo = 'check' then 'Control con problema: ' else 'Medición fuera de rango: ' end || new.paso, 200);
  detalle := case when new.tipo = 'check' then 'Punto de control marcado con problema'
    else 'Valor medido: ' || trim(to_char(new.valor, 'FM999999990.###')) || coalesce(' ' || new.unidad, '')
      || ' (aceptable: ' || coalesce(trim(to_char(new.minimo, 'FM999999990.###')), '—') || ' a ' || coalesce(trim(to_char(new.maximo, 'FM999999990.###')), '—') || ')' end
    || case when new.origen = 'turno' then ' · checklist de inicio de turno' else ' · checklist del preventivo' end
    || coalesce(' · ' || nullif(btrim(new.nota), ''), '');
  if new.origen = 'turno' then
    select id into rid from public.reportes_falla where equipo_id = e.id and estado = 'nuevo' and texto like v_titulo || '%' limit 1;
    if rid is null then
      select clave into falla from public.listas where lista = 'tipo_falla' and activo order by (clave = 'otro') desc, orden limit 1;
      rid := gen_random_uuid();
      insert into public.reportes_falla (id, equipo_id, tipo_falla, parada, texto, operario_id, hecho_en)
      values (rid, e.id, coalesce(falla, 'otro'), false, v_titulo || ' — ' || detalle, coalesce(auth.uid(), new.creado_por), new.hecho_en);
    end if;
    update public.mediciones set alarma_reporte_id = rid where id = new.id;
  else
    select x.id into oid from public.ordenes x where x.equipo_id = e.id and x.titulo = v_titulo
      and x.estado in ('abierta','asignada','esperando_repuesto','en_curso') limit 1;
    if oid is null then
      oid := gen_random_uuid();
      insert into public.ordenes (id, equipo_id, titulo, descripcion, tipo, parada, prioridad, vence)
      values (oid, e.id, v_titulo, detalle, 'correctiva', false, public.prioridad_de(e.criticidad, false), current_date + 7);
      perform public._avisar(array(select public._destinatarios(array['jefe','encargado'], array[e.empresa_duena_id, e.empresa_ubicacion_id])),
        'medicion_fuera_rango', 'Fuera de rango en ' || e.codigo, v_titulo || ' · se generó una orden correctiva', '/ordenes/' || oid);
    end if;
    update public.mediciones set alarma_orden_id = oid where id = new.id;
  end if;
  return null;
end $$;
drop trigger if exists c_medicion on public.mediciones;
create trigger c_medicion after insert on public.mediciones for each row execute function public.medicion_alarma();

-- El horómetro lo puede cargar también el operario (checklist de turno). Para evitar errores de
-- tipeo, no puede bajar respecto de la última lectura (salvo el jefe, que corrige).
create or replace function public.cargar_horometro(p_equipo uuid, p_valor numeric)
returns void language plpgsql security definer set search_path = public as $$
declare h numeric;
begin
  if not public.activo() or not public.veo_equipo(p_equipo) then perform public._error('No podés cargar el horómetro de ese equipo.'); end if;
  if p_valor is null or p_valor < 0 then perform public._error('El horómetro no puede ser negativo.'); end if;
  select horometro into h from public.equipos where id = p_equipo;
  if h is not null and p_valor < h and not public.es('jefe') then
    perform public._error('La lectura (' || trim(to_char(p_valor, 'FM999999990.#')) || ' h) es menor que la anterior (' || trim(to_char(h, 'FM999999990.#')) || ' h). Revisá el número; si el horómetro se cambió, avisale al jefe de mantenimiento.');
  end if;
  update public.equipos set horometro = p_valor, horometro_fecha = current_date where id = p_equipo;
end $$;

-- =====================================================================
-- 2. Órdenes preventivas automáticas
-- =====================================================================
-- Crea la orden de cada tarea activa que pasó a «próxima» o «vencida» y no tiene orden abierta.
-- La corre la tarea diaria (sin usuario) o el jefe / encargado con «Generar ahora» (solo sus empresas).
create or replace function public.generar_preventivos() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; nid uuid; v_vence date; asig uuid; manual boolean := auth.uid() is not null;
begin
  if manual and not public.es('jefe','encargado') then perform public._error('Las órdenes las genera el jefe o el encargado.'); end if;
  if not manual and coalesce((select valor from public.config where clave = 'prev_auto'), 'true'::jsonb) = 'false'::jsonb then return 0; end if;
  for r in select p.*, e.criticidad, e.horometro as h_eq from public.preventivos p join public.equipos e on e.id = p.equipo_id
           where p.activo and e.estado <> 'baja' and public.preventivo_estado(p, e.horometro) in ('proxima','vencida')
             and not exists (select 1 from public.ordenes x where x.preventivo_id = p.id and x.estado in ('abierta','asignada','esperando_repuesto','en_curso'))
             and (not manual or public.veo_equipo(p.equipo_id)) loop
    v_vence := case when r.unidad = 'horas' then current_date + 7
      else greatest(current_date, (r.ultima_fecha + (r.frecuencia || ' ' || case r.unidad when 'dias' then 'days' when 'semanas' then 'weeks' when 'meses' then 'months' else 'years' end)::interval)::date) end;
    asig := case when r.asignado_a is not null and public._puede_trabajar(r.asignado_a, r.equipo_id) then r.asignado_a end;
    nid := gen_random_uuid();
    insert into public.ordenes (id, equipo_id, preventivo_id, tipo, titulo, descripcion, asignado_a, vence, horas_estimadas, prioridad, estado)
    values (nid, r.equipo_id, r.id, 'preventiva', left('Preventivo: ' || r.titulo, 200), r.descripcion, asig, v_vence, r.horas_estimadas,
            public.prioridad_de(r.criticidad, false), case when asig is not null then 'asignada' else 'abierta' end);
    n := n + 1;
  end loop;
  return n;
end $$;

-- =====================================================================
-- 3. Stock de repuestos
-- =====================================================================
create table if not exists public.repuestos (
  id             uuid primary key default gen_random_uuid(),
  codigo         text,
  nombre         text not null check (length(btrim(nombre)) between 2 and 200),
  unidad         text not null default 'u.',
  stock          numeric(12,3) not null default 0,
  minimo         numeric(12,3) not null default 0 check (minimo >= 0),
  punto_pedido   numeric(12,3) not null default 0 check (punto_pedido >= 0),
  costo_unitario numeric(14,2) check (costo_unitario is null or costo_unitario >= 0),
  ubicacion      text,
  proveedor_id   uuid references public.proveedores(id),
  empresa_id     uuid references public.empresas(id),     -- dónde está guardado (para el pedido de compra)
  notas          text,
  activo         boolean not null default true,
  ejemplo        boolean not null default false
);
select public._control('public.repuestos');
create unique index if not exists repuestos_codigo on public.repuestos (upper(codigo)) where codigo is not null and activo;
drop trigger if exists no_borrar on public.repuestos;
create trigger no_borrar before delete on public.repuestos for each row execute function public.no_se_borra();
do $$ begin
  alter table public.pedidos_compra add constraint pedidos_repuesto_fk foreign key (repuesto_id) references public.repuestos(id);
exception when duplicate_object then null; end $$;

create table if not exists public.movimientos_stock (
  id             uuid primary key default gen_random_uuid(),
  repuesto_id    uuid not null references public.repuestos(id),
  tipo           text not null check (tipo in ('ingreso','consumo','devolucion','ajuste')),
  cantidad       numeric(12,3) not null check (cantidad >= 0),   -- en un ajuste, el stock contado
  stock_antes    numeric(12,3),
  stock_despues  numeric(12,3),
  orden_id       uuid references public.ordenes(id) on delete set null,
  pedido_id      uuid references public.pedidos_compra(id) on delete set null,
  costo_id       uuid,                          -- la línea de costo de la orden que refleja este repuesto
  costo_unitario numeric(14,2),
  nota           text,
  hecho_en       timestamptz not null default now(),
  ejemplo        boolean not null default false,
  check (tipo = 'ajuste' or cantidad > 0),
  check (tipo not in ('consumo','devolucion') or orden_id is not null)
);
select public._control('public.movimientos_stock');
create index if not exists movstock_repuesto on public.movimientos_stock (repuesto_id, hecho_en desc);
create index if not exists movstock_orden on public.movimientos_stock (orden_id);
drop trigger if exists no_borrar on public.movimientos_stock;
create trigger no_borrar before delete on public.movimientos_stock for each row execute function public.no_se_borra();

alter table public.repuestos enable row level security;
alter table public.movimientos_stock enable row level security;
select public._politica('ver', 'repuestos', 'select', 'public.es(''jefe'',''encargado'',''tecnico'',''direccion'')');
select public._politica('crear', 'repuestos', 'insert', null, 'public.es(''jefe'',''encargado'') and stock = 0');
select public._politica('modificar', 'repuestos', 'update', 'public.es(''jefe'',''encargado'')', 'public.es(''jefe'',''encargado'')');
select public._politica('ver', 'movimientos_stock', 'select', 'public.es(''jefe'',''encargado'',''tecnico'',''direccion'')');
select public._politica('crear', 'movimientos_stock', 'insert', null,
  'case when tipo in (''consumo'',''devolucion'') then public.trabajo_en(orden_id) else public.es(''jefe'',''encargado'') end');

-- El stock solo cambia con movimientos
create or replace function public.guardia_repuesto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.stock := 0; end if;
  elsif new.stock is distinct from old.stock and not public._en_transicion() then
    raise exception 'El stock se cambia con un movimiento (ingreso, consumo o ajuste por conteo).' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists c_guardia on public.repuestos;
create trigger c_guardia before insert or update on public.repuestos for each row execute function public.guardia_repuesto();

create or replace function public.movimiento_stock() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.repuestos; o public.ordenes; nuevo numeric; usado numeric;
begin
  select * into r from public.repuestos where id = new.repuesto_id for update;
  if r.id is null then raise exception 'No existe el repuesto.'; end if;
  if not r.activo and new.tipo in ('consumo','ingreso') then raise exception 'El repuesto «%» está dado de baja.', r.nombre; end if;
  if new.orden_id is not null then
    select * into o from public.ordenes where id = new.orden_id;
    if new.tipo in ('consumo','devolucion') and o.estado in ('cerrada','anulada') then
      raise exception 'La orden está %: no se le cargan repuestos.', o.estado using errcode = '42501';
    end if;
    if new.tipo = 'devolucion' then
      select coalesce(sum(case tipo when 'consumo' then cantidad else -cantidad end), 0) into usado
        from public.movimientos_stock where orden_id = new.orden_id and repuesto_id = new.repuesto_id and tipo in ('consumo','devolucion');
      if new.cantidad > usado then
        raise exception 'Se devuelve más de lo que se usó en la orden (se usaron %).', trim(to_char(usado, 'FM999999990.###')) using errcode = '42501';
      end if;
    end if;
  end if;
  if auth.uid() is not null then new.costo_id := null; end if;
  nuevo := case new.tipo when 'ingreso' then r.stock + new.cantidad when 'devolucion' then r.stock + new.cantidad
                         when 'consumo' then r.stock - new.cantidad else new.cantidad end;
  if nuevo < 0 then
    raise exception 'No hay stock suficiente de «%»: quedan % %.', r.nombre, trim(to_char(r.stock, 'FM999999990.###')), r.unidad using errcode = '42501';
  end if;
  new.stock_antes := r.stock; new.stock_despues := nuevo;
  new.costo_unitario := coalesce(new.costo_unitario, r.costo_unitario);
  return new;
end $$;
drop trigger if exists b_movimiento on public.movimientos_stock;
create trigger b_movimiento before insert on public.movimientos_stock for each row execute function public.movimiento_stock();

create or replace function public.movimiento_stock_aplicar() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.repuestos; cid uuid; c public.costos_orden;
begin
  select * into r from public.repuestos where id = new.repuesto_id;
  perform public._transicion();
  update public.repuestos set stock = new.stock_despues,
    costo_unitario = case when new.tipo = 'ingreso' and new.costo_unitario is not null then new.costo_unitario else costo_unitario end
    where id = new.repuesto_id;
  -- El consumo desde una orden suma su costo a la orden (y la devolución lo descuenta)
  -- (una sola línea de costo por repuesto y orden: la devolución le resta)
  if new.tipo in ('consumo','devolucion') and new.orden_id is not null then
    select x.* into c from public.costos_orden x where x.id in (select costo_id from public.movimientos_stock
      where orden_id = new.orden_id and repuesto_id = new.repuesto_id and costo_id is not null) limit 1;
    if c.id is null and new.tipo = 'consumo' then
      insert into public.costos_orden (orden_id, tipo, descripcion, cantidad, costo_unitario)
      values (new.orden_id, 'repuesto', left(coalesce(r.codigo || ' · ', '') || r.nombre || ' (del stock)', 200), new.cantidad, coalesce(new.costo_unitario, 0))
      returning id into cid;
    elsif c.id is not null then
      cid := c.id;
      if new.tipo = 'consumo' then
        update public.costos_orden set cantidad = cantidad + new.cantidad where id = c.id;
      elsif c.cantidad - new.cantidad > 0 then
        update public.costos_orden set cantidad = cantidad - new.cantidad where id = c.id;
      else
        update public.movimientos_stock set costo_id = null where costo_id = c.id;
        delete from public.costos_orden where id = c.id;
        cid := null;
      end if;
    end if;
    if cid is not null then update public.movimientos_stock set costo_id = cid where id = new.id; end if;
  end if;
  -- Stock bajo: aviso al cruzar el punto de pedido
  if new.stock_despues <= r.punto_pedido and new.stock_antes > r.punto_pedido and not public._sin_avisos() then
    perform public._avisar(array(select public._destinatarios(array['jefe','encargado'], array[coalesce(r.empresa_id, (select id from public.empresas order by orden limit 1))])),
      'stock_bajo', 'Stock bajo: ' || r.nombre, 'Quedan ' || trim(to_char(new.stock_despues, 'FM999999990.###')) || ' ' || r.unidad
      || ' (punto de pedido: ' || trim(to_char(r.punto_pedido, 'FM999999990.###')) || '). Pedilo desde Stock.', '/stock');
  end if;
  return null;
end $$;
drop trigger if exists c_movimiento on public.movimientos_stock;
create trigger c_movimiento after insert on public.movimientos_stock for each row execute function public.movimiento_stock_aplicar();

-- Al recibir un pedido de compra de un repuesto del stock, entra al stock
create or replace function public.pedido_al_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.repuesto_id is not null and new.estado = 'recibido' and old.estado <> 'recibido' then
    insert into public.movimientos_stock (repuesto_id, tipo, cantidad, pedido_id, costo_unitario, nota)
    values (new.repuesto_id, 'ingreso', new.cantidad, new.id,
            case when new.monto_estimado is not null and new.cantidad > 0 then round(new.monto_estimado / new.cantidad, 2) end,
            'Pedido de compra PC-' || lpad(new.numero::text, 4, '0'));
  end if;
  return null;
end $$;
drop trigger if exists e_stock on public.pedidos_compra;
create trigger e_stock after update of estado on public.pedidos_compra for each row execute function public.pedido_al_stock();

-- Pedir reposición de un repuesto (jefe o encargado): queda pendiente de aprobación
create or replace function public.pedir_reposicion(p_repuesto uuid, p_cantidad numeric, p_monto numeric default null, p_empresa uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare r public.repuestos; emp uuid; nid uuid;
begin
  if not public.es('jefe','encargado') then perform public._error('La reposición la pide el jefe o el encargado.'); end if;
  select * into r from public.repuestos where id = p_repuesto;
  if r.id is null then perform public._error('No existe el repuesto.'); end if;
  if coalesce(p_cantidad, 0) <= 0 then perform public._error('Indicá la cantidad.'); end if;
  emp := coalesce(p_empresa, r.empresa_id, (select ue.empresa_id from public.usuario_empresas ue where ue.usuario_id = auth.uid() limit 1),
                  (select id from public.empresas where activa order by orden limit 1));
  if not public.mi_empresa(emp) then perform public._error('No tenés acceso a esa empresa.'); end if;
  if exists (select 1 from public.pedidos_compra where repuesto_id = r.id and estado in ('pendiente','aprobado')) then
    perform public._error('Ya hay un pedido en trámite para «' || r.nombre || '».');
  end if;
  insert into public.pedidos_compra (repuesto_id, empresa_id, descripcion, cantidad, monto_estimado, proveedor_id)
  values (r.id, emp, left('Reposición de stock: ' || coalesce(r.codigo || ' · ', '') || r.nombre, 300), p_cantidad,
          coalesce(p_monto, case when r.costo_unitario is not null then round(r.costo_unitario * p_cantidad, 2) end), r.proveedor_id)
  returning id into nid;
  return nid;
end $$;

-- =====================================================================
-- 4. Aprender de las fallas
-- =====================================================================
create table if not exists public.analisis_falla (
  id             uuid primary key default gen_random_uuid(),
  equipo_id      uuid not null references public.equipos(id) on delete cascade,
  orden_id       uuid references public.ordenes(id) on delete cascade,
  problema       text not null check (length(btrim(problema)) >= 2),
  porques        jsonb not null default '[]' check (jsonb_typeof(porques) = 'array'),
  causa_raiz     text,
  accion         text,
  responsable_id uuid references public.usuarios(id) on delete set null,
  fecha_accion   date,
  preventivo_id  uuid references public.preventivos(id) on delete set null,
  estado         text not null default 'abierto' check (estado in ('abierto','cerrado','descartado')),
  ejemplo        boolean not null default false
);
select public._control('public.analisis_falla');
create index if not exists analisis_equipo on public.analisis_falla (equipo_id);
drop trigger if exists no_borrar on public.analisis_falla;
create trigger no_borrar before delete on public.analisis_falla for each row execute function public.no_se_borra();
alter table public.analisis_falla enable row level security;
select public._politica('ver', 'analisis_falla', 'select', 'public.es(''jefe'',''encargado'',''tecnico'',''direccion'') and public.veo_equipo(equipo_id)');
select public._politica('crear', 'analisis_falla', 'insert', null, 'public.es(''jefe'',''encargado'') and public.veo_equipo(equipo_id)');
select public._politica('modificar', 'analisis_falla', 'update', 'public.es(''jefe'',''encargado'') and public.veo_equipo(equipo_id)', 'public.es(''jefe'',''encargado'')');

-- Falla repetida: al crearse una correctiva, si el equipo ya suma N en el período, avisa
create or replace function public.avisar_falla_repetida() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; lim int; dias int; e public.equipos;
begin
  if new.tipo <> 'correctiva' or public._sin_avisos() then return null; end if;
  lim := coalesce((select (valor #>> '{}')::int from public.config where clave = 'falla_repetida_n'), 3);
  dias := coalesce((select (valor #>> '{}')::int from public.config where clave = 'falla_repetida_dias'), 90);
  select count(*) into n from public.ordenes where equipo_id = new.equipo_id and tipo = 'correctiva' and estado <> 'anulada'
    and creado_en >= now() - make_interval(days => dias);
  if n >= lim then
    select * into e from public.equipos where id = new.equipo_id;
    perform public._avisar(array(select public._destinatarios(array['jefe','encargado'], array[e.empresa_duena_id, e.empresa_ubicacion_id])),
      'falla_repetida', 'Falla repetida: ' || e.codigo, e.nombre || ' lleva ' || n || ' correctivas en ' || dias || ' días. Analizá la causa raíz.', '/analisis?equipo=' || e.id);
  end if;
  return null;
end $$;
drop trigger if exists e_repetida on public.ordenes;
create trigger e_repetida after insert on public.ordenes for each row execute function public.avisar_falla_repetida();

-- =====================================================================
-- 6. Plantillas de plan por tipo de equipo
-- =====================================================================
create table if not exists public.plantillas_preventivo (
  id              uuid primary key default gen_random_uuid(),
  tipo_equipo     text not null references public.tipos_equipo(sigla) on update cascade,
  titulo          text not null check (length(btrim(titulo)) between 2 and 200),
  descripcion     text,
  frecuencia      int not null check (frecuencia between 1 and 100000),
  unidad          text not null check (unidad in ('dias','semanas','meses','anios','horas')),
  aviso_dias      int not null default 7 check (aviso_dias between 0 and 365),
  aviso_horas     numeric(10,1) not null default 50 check (aviso_horas >= 0),
  horas_estimadas numeric(7,2) check (horas_estimadas is null or horas_estimadas between 0 and 1000),
  pasos           jsonb not null default '[]' check (jsonb_typeof(pasos) = 'array'),
  kit             jsonb not null default '[]' check (jsonb_typeof(kit) = 'array'),
  activo          boolean not null default true,
  ejemplo         boolean not null default false
);
select public._control('public.plantillas_preventivo');
do $$ begin
  alter table public.preventivos add constraint preventivos_plantilla_fk foreign key (plantilla_id) references public.plantillas_preventivo(id) on delete set null;
exception when duplicate_object then null; end $$;
drop trigger if exists no_borrar on public.plantillas_preventivo;
create trigger no_borrar before delete on public.plantillas_preventivo for each row execute function public.no_se_borra();
alter table public.plantillas_preventivo enable row level security;
select public._politica('ver', 'plantillas_preventivo', 'select', 'public.es(''jefe'',''encargado'',''tecnico'',''direccion'')');
select public._politica('crear', 'plantillas_preventivo', 'insert', null, 'public.es(''jefe'')');
select public._politica('modificar', 'plantillas_preventivo', 'update', 'public.es(''jefe'')', 'public.es(''jefe'')');

-- Aplica la plantilla a los equipos de su tipo que todavía no la tienen. Con p_actualizar, además
-- copia los cambios de la plantilla a las tareas que ya salieron de ella (sin tocar la última vez que se hizo).
create or replace function public._aplicar_plantilla(t public.plantillas_preventivo, p_equipo uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into public.preventivos (equipo_id, plantilla_id, titulo, descripcion, frecuencia, unidad, aviso_dias, aviso_horas, horas_estimadas, pasos, kit)
  select e.id, t.id, t.titulo, t.descripcion, t.frecuencia, t.unidad, t.aviso_dias, t.aviso_horas, t.horas_estimadas, t.pasos, t.kit
  from public.equipos e
  where e.tipo = t.tipo_equipo and e.estado <> 'baja' and (p_equipo is null or e.id = p_equipo)
    and not exists (select 1 from public.preventivos p where p.equipo_id = e.id and p.plantilla_id = t.id);
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.aplicar_plantilla(p_plantilla uuid, p_actualizar boolean default false) returns int
language plpgsql security definer set search_path = public as $$
declare t public.plantillas_preventivo; n int;
begin
  if not public.es('jefe') then perform public._error('Las plantillas las aplica el jefe de mantenimiento.'); end if;
  select * into t from public.plantillas_preventivo where id = p_plantilla;
  if t.id is null or not t.activo then perform public._error('No existe la plantilla o está dada de baja.'); end if;
  n := public._aplicar_plantilla(t);
  if p_actualizar then
    update public.preventivos set titulo = t.titulo, descripcion = t.descripcion, frecuencia = t.frecuencia, unidad = t.unidad,
      aviso_dias = t.aviso_dias, aviso_horas = t.aviso_horas, horas_estimadas = t.horas_estimadas, pasos = t.pasos, kit = t.kit
      where plantilla_id = t.id and activo;
  end if;
  return n;
end $$;
-- Equipo nuevo: recibe las tareas de las plantillas de su tipo
create or replace function public.equipo_con_plantillas() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.plantillas_preventivo;
begin
  if coalesce((select valor from public.config where clave = 'plantillas_auto'), 'true'::jsonb) = 'false'::jsonb or public._sin_avisos() then return null; end if;
  for t in select * from public.plantillas_preventivo where tipo_equipo = new.tipo and activo loop
    perform public._aplicar_plantilla(t, new.id);
  end loop;
  return null;
end $$;
drop trigger if exists e_plantillas on public.equipos;
create trigger e_plantillas after insert on public.equipos for each row execute function public.equipo_con_plantillas();

-- =====================================================================
-- 7. Vencimientos legales y de seguridad
-- =====================================================================
create table if not exists public.vencimientos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references public.empresas(id),
  equipo_id        uuid references public.equipos(id) on delete cascade,
  categoria        text not null check (categoria in ('matafuegos','puesta_tierra','recipiente_presion','ascensor','electrico','habilitacion','garantia','seguro','otro')),
  descripcion      text not null check (length(btrim(descripcion)) >= 2),
  vence            date not null,
  aviso_dias       int not null default 30 check (aviso_dias between 0 and 365),
  frecuencia_meses int check (frecuencia_meses is null or frecuencia_meses between 1 and 120),
  ultima_fecha     date,
  certificado_ruta text,                       -- bucket documentos
  proveedor_id     uuid references public.proveedores(id),
  notas            text,
  activo           boolean not null default true,
  ejemplo          boolean not null default false
);
select public._control('public.vencimientos');
create index if not exists vencimientos_vence on public.vencimientos (vence) where activo;
drop trigger if exists no_borrar on public.vencimientos;
create trigger no_borrar before delete on public.vencimientos for each row execute function public.no_se_borra();
alter table public.vencimientos enable row level security;
select public._politica('ver', 'vencimientos', 'select', 'public.es(''jefe'',''encargado'',''tecnico'',''direccion'') and public.mi_empresa(empresa_id)');
select public._politica('crear', 'vencimientos', 'insert', null, 'public.es(''jefe'')');
select public._politica('modificar', 'vencimientos', 'update', 'public.es(''jefe'')', 'public.es(''jefe'')');

-- =====================================================================
-- Tarea diaria: además de los avisos, genera las órdenes preventivas y avisa los vencimientos
-- =====================================================================
create or replace function public.avisos_diarios() returns int
language plpgsql security definer set search_path = public as $$
declare o record; n int := 0; u record; v record; hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  abiertas int; paradas int; reportes int; compras int; vencidas int; prev int; generadas int := 0; stock int;
begin
  -- Órdenes preventivas automáticas (si está activado)
  begin generadas := public.generar_preventivos(); exception when others then raise notice 'generar_preventivos: %', sqlerrm; end;
  -- Órdenes vencidas (una vez por día cada una)
  for o in select x.*, e.codigo, e.empresa_duena_id, e.empresa_ubicacion_id from public.ordenes x join public.equipos e on e.id = x.equipo_id
           where x.vence < hoy and x.estado in ('abierta','asignada','esperando_repuesto','en_curso') loop
    perform public._avisar(array(select public._destinatarios(array['encargado'], array[o.empresa_duena_id, o.empresa_ubicacion_id])) || o.asignado_a,
      'orden_vencida', 'Orden vencida: ' || public._ot(o.numero), o.titulo || ' · ' || o.codigo || ' · venció el ' || to_char(o.vence, 'DD/MM/YYYY'), '/ordenes/' || o.id);
    n := n + 1;
  end loop;
  -- Vencimientos legales: al entrar en el aviso, una vez por semana mientras siga pendiente, y el día que vence
  for v in select x.*, coalesce(e.codigo, em.sigla) as donde from public.vencimientos x join public.empresas em on em.id = x.empresa_id
           left join public.equipos e on e.id = x.equipo_id
           where x.activo and x.vence - x.aviso_dias <= hoy and ((hoy - (x.vence - x.aviso_dias)) % 7 = 0 or x.vence = hoy or x.vence < hoy and (hoy - x.vence) % 7 = 0) loop
    perform public._avisar(array(select public._destinatarios(array['jefe','encargado'], array[v.empresa_id])),
      'vencimiento', case when v.vence < hoy then 'Vencido: ' else 'Vence el ' || to_char(v.vence, 'DD/MM') || ': ' end || v.descripcion,
      v.donde || ' · renovalo y cargá el certificado en Vencimientos.', '/vencimientos');
  end loop;
  -- Preventivos vencidos sin orden abierta: un aviso por persona con la cantidad
  for u in select id, perfil from public.usuarios where activo and perfil in ('jefe','encargado') loop
    select count(*) into prev from public.preventivos p join public.equipos e on e.id = p.equipo_id
      where p.activo and e.estado <> 'baja' and public.preventivo_estado(p, e.horometro) = 'vencida'
        and not exists (select 1 from public.ordenes x where x.preventivo_id = p.id and x.estado in ('abierta','asignada','esperando_repuesto','en_curso'))
        and (u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id in (e.empresa_duena_id, e.empresa_ubicacion_id)));
    if prev > 0 then
      perform public._avisar(array[u.id], 'preventivos_vencidos', prev || case when prev = 1 then ' preventivo vencido' else ' preventivos vencidos' end,
        'Generá las órdenes desde Preventivos.', '/preventivos');
    end if;
  end loop;
  -- Resumen del día, con lo de las empresas de cada uno
  for u in select id, perfil from public.usuarios where activo and perfil in ('jefe','direccion') loop
    select count(*) filter (where x.estado in ('abierta','asignada','esperando_repuesto','en_curso')),
           count(*) filter (where x.estado in ('abierta','asignada','esperando_repuesto','en_curso') and x.vence < hoy)
      into abiertas, vencidas
      from public.ordenes x join public.equipos e on e.id = x.equipo_id
      where u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id in (e.empresa_duena_id, e.empresa_ubicacion_id));
    select count(*) into paradas from public.equipos e where e.estado in ('detenido','en_reparacion')
      and (u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id in (e.empresa_duena_id, e.empresa_ubicacion_id)));
    select count(*) into reportes from public.reportes_falla r join public.equipos e on e.id = r.equipo_id where r.estado = 'nuevo'
      and (u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id in (e.empresa_duena_id, e.empresa_ubicacion_id)));
    select count(*) into compras from public.pedidos_compra p where p.estado = 'pendiente'
      and (u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id = p.empresa_id));
    select count(*) into prev from public.preventivos p join public.equipos e on e.id = p.equipo_id
      where p.activo and e.estado <> 'baja' and public.preventivo_estado(p, e.horometro) = 'vencida'
        and (u.perfil = 'jefe' or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id in (e.empresa_duena_id, e.empresa_ubicacion_id)));
    select count(*) into stock from public.repuestos r where r.activo and r.stock <= r.punto_pedido and r.punto_pedido > 0;
    perform public._avisar(array[u.id], 'resumen_diario', 'Resumen del día · ' || to_char(hoy, 'DD/MM'),
      abiertas || ' órdenes pendientes' || case when vencidas > 0 then ' (' || vencidas || ' vencidas)' else '' end
      || ' · ' || prev || ' preventivos vencidos' || case when generadas > 0 then ' · ' || generadas || ' órdenes preventivas nuevas' else '' end
      || ' · ' || paradas || ' máquinas paradas · ' || reportes || ' reportes sin atender · ' || compras || ' compras por aprobar'
      || case when stock > 0 then ' · ' || stock || ' repuestos con stock bajo' else '' end,
      '/');
  end loop;
  return n;
end $$;

-- =====================================================================
-- Registro de cambios, tiempo real y permisos de las funciones nuevas
-- =====================================================================
create or replace function public._etiqueta(tabla text, r jsonb) returns text
language sql stable security definer set search_path = public as $$
  select case tabla
    when 'equipos'            then 'el equipo ' || (r->>'codigo') || ' «' || (r->>'nombre') || '»'
    when 'ordenes'            then 'la orden OT-' || lpad(r->>'numero', 4, '0') || ' «' || (r->>'titulo') || '»'
    when 'pedidos_compra'     then 'el pedido de compra PC-' || lpad(r->>'numero', 4, '0') || ' «' || (r->>'descripcion') || '»'
    when 'fichas'             then case when (r->>'es_cierre')::boolean then 'la ficha de cierre' else 'una ficha de trabajo' end || ' de la OT-'
                                   || coalesce((select lpad(numero::text, 4, '0') from public.ordenes where id = (r->>'orden_id')::uuid), '?')
    when 'costos_orden'       then 'el costo «' || (r->>'descripcion') || '» de la OT-' || coalesce((select lpad(numero::text, 4, '0') from public.ordenes where id = (r->>'orden_id')::uuid), '?')
    when 'reportes_falla'     then 'un reporte de falla en ' || coalesce((select codigo from public.equipos where id = (r->>'equipo_id')::uuid), '?')
    when 'movimientos_equipo' then case r->>'tipo' when 'prestamo' then 'el préstamo' when 'reparacion_externa' then 'la reparación externa'
                                   when 'baja' then 'la baja' else 'la reubicación' end || ' de ' || coalesce((select codigo from public.equipos where id = (r->>'equipo_id')::uuid), '?')
    when 'documentos'         then 'el documento «' || (r->>'nombre') || '» de ' || coalesce((select codigo from public.equipos where id = (r->>'equipo_id')::uuid), '?')
    when 'adjuntos'           then 'un archivo (' || (r->>'tipo') || ')'
    when 'usuarios'           then 'el usuario ' || (r->>'nombre') || ' (' || (r->>'usuario') || ')'
    when 'usuario_empresas'   then 'el acceso de ' || coalesce((select nombre from public.usuarios where id = (r->>'usuario_id')::uuid), '?')
                                   || ' a ' || coalesce((select sigla from public.empresas where id = (r->>'empresa_id')::uuid), '?')
    when 'empresas'           then 'la empresa ' || (r->>'sigla')
    when 'areas'              then 'el área «' || (r->>'nombre') || '»'
    when 'tipos_equipo'       then 'el tipo de equipo ' || (r->>'sigla') || ' «' || (r->>'nombre') || '»'
    when 'listas'             then 'la opción «' || (r->>'nombre') || '» de ' || replace(r->>'lista', '_', ' ')
    when 'proveedores'        then 'el proveedor «' || (r->>'nombre') || '»'
    when 'config'             then 'el parámetro ' || (r->>'clave')
    when 'temas'              then 'la apariencia (versión ' || (r->>'version') || ')'
    when 'facturacion'        then 'la facturación de ' || coalesce((select sigla from public.empresas where id = (r->>'empresa_id')::uuid), '?')
                                   || ' de ' || to_char((r->>'mes')::date, 'MM/YYYY')
    when 'preventivos'        then 'la tarea preventiva «' || (r->>'titulo') || '» de ' || coalesce((select codigo from public.equipos where id = (r->>'equipo_id')::uuid), '?')
    when 'repuestos'          then 'el repuesto «' || (r->>'nombre') || '»'
    when 'analisis_falla'     then 'el análisis de falla de ' || coalesce((select codigo from public.equipos where id = (r->>'equipo_id')::uuid), '?')
    when 'plantillas_preventivo' then 'la plantilla «' || (r->>'titulo') || '» de ' || (r->>'tipo_equipo')
    when 'vencimientos'       then 'el vencimiento «' || (r->>'descripcion') || '»'
    else tabla end
$$;
do $$
declare t text;
begin
  foreach t in array array['repuestos','analisis_falla','plantillas_preventivo','vencimientos'] loop
    execute format('drop trigger if exists z_registrar on public.%I', t);
    execute format('create trigger z_registrar after insert or update or delete on public.%I for each row execute function public.registrar(%L)', t, 'id');
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['mediciones','repuestos','movimientos_stock','analisis_falla','plantillas_preventivo','vencimientos'] loop
      begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;

-- Funciones que la app puede llamar (con sesión); el resto queda interno
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as firma, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('medicion_nueva','medicion_alarma','generar_preventivos','guardia_repuesto','movimiento_stock',
             'movimiento_stock_aplicar','pedido_al_stock','pedir_reposicion','avisar_falla_repetida','_aplicar_plantilla','aplicar_plantilla',
             'equipo_con_plantillas','cargar_horometro','avisos_diarios') and p.prorettype <> 'trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon', f.firma);
    if f.proname in ('generar_preventivos','pedir_reposicion','aplicar_plantilla','cargar_horometro') then
      execute format('grant execute on function %s to authenticated', f.firma);
    else
      execute format('revoke execute on function %s from authenticated', f.firma);
    end if;
  end loop;
end $$;
