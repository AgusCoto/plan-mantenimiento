-- =====================================================================
-- App de mantenimiento · 16 · Indicadores de mantenimiento (27/11/2026)
--   MTBF, MTTR, disponibilidad, confiabilidad, backlog, costo sobre facturación (CMF),
--   costo sobre valor de reposición (CPMV) y distribución por tipo de mantenimiento.
--   La app los calcula sola con lo que ya se registra (órdenes, fichas, costos). A mano se cargan
--   solo los datos que la app no puede saber:
--     · equipos.horas_semana       horas de operación por semana del equipo (si no, el valor general)
--     · equipos.valor_reposicion   cuánto costaría comprarlo nuevo (para el CPMV)
--     · ordenes.horas_estimadas    horas de trabajo previstas (para el backlog; si no, se estiman)
--     · facturacion                facturación mensual de cada empresa (para el CMF)
-- Se puede correr más de una vez.
-- =====================================================================

alter table public.equipos add column if not exists horas_semana numeric(5,1);
alter table public.equipos add column if not exists valor_reposicion numeric(16,2);
alter table public.ordenes add column if not exists horas_estimadas numeric(7,2);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'equipos_horas_semana_rango') then
    alter table public.equipos add constraint equipos_horas_semana_rango check (horas_semana is null or horas_semana between 0 and 168);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'equipos_valor_reposicion_pos') then
    alter table public.equipos add constraint equipos_valor_reposicion_pos check (valor_reposicion is null or valor_reposicion >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ordenes_horas_estimadas_rango') then
    alter table public.ordenes add constraint ordenes_horas_estimadas_rango check (horas_estimadas is null or horas_estimadas between 0 and 1000);
  end if;
end $$;

-- ---------- Facturación mensual de cada empresa (solo el jefe la carga; la ven el jefe y dirección) ----------
create table if not exists public.facturacion (
  id          uuid primary key default gen_random_uuid(),
  empresa_id  uuid not null references public.empresas(id),
  mes         date not null check (extract(day from mes) = 1),      -- primer día del mes
  monto       numeric(16,2) not null check (monto >= 0),
  unique (empresa_id, mes)
);
select public._control('public.facturacion');
alter table public.facturacion enable row level security;
select public._politica('ver', 'facturacion', 'select', 'public.es(''jefe'',''direccion'')');
select public._politica('crear', 'facturacion', 'insert', null, 'public.es(''jefe'')');
select public._politica('modificar', 'facturacion', 'update', 'public.es(''jefe'')', 'public.es(''jefe'')');
drop trigger if exists no_borrar on public.facturacion;
create trigger no_borrar before delete on public.facturacion for each row execute function public.no_se_borra();

-- ---------- Parámetros de los indicadores (los cambia el jefe en la pantalla de indicadores) ----------
insert into public.config (clave, valor) values
  ('kpi_horas_semana', '40'),          -- horas de operación por semana de un equipo, si no tiene las suyas
  ('kpi_horas_tecnico_dia', '8'),      -- horas de trabajo por día de cada técnico (capacidad para el backlog)
  ('kpi_horas_confiabilidad', '168'),  -- período para la confiabilidad (168 h = una semana)
  ('kpi_horas_por_orden', '2')         -- horas estimadas de una orden cuando no hay historial para estimarlas
on conflict (clave) do nothing;

-- ---------- Registro de cambios y tiempo real ----------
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
    else tabla end
$$;
drop trigger if exists z_registrar on public.facturacion;
create trigger z_registrar after insert or update or delete on public.facturacion for each row execute function public.registrar('id');
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.facturacion; exception when duplicate_object then null; end;
  end if;
end $$;
