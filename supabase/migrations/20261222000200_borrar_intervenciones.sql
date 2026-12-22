-- Borrar intervenciones (fichas) del historial, siempre con la autorización del jefe de mantenimiento:
--   · el jefe las borra él mismo (con el motivo);
--   · el encargado y los técnicos piden el borrado con el motivo; el jefe recibe el aviso y lo aprueba o lo rechaza.
-- Al borrarse una ficha se borran sus fotos y su firma. Si era la ficha de cierre, la orden vuelve a «en curso».
-- Queda el pedido con un resumen de lo borrado (quién lo pidió, quién lo autorizó y por qué).

create table if not exists public.pedidos_borrado (
  id            uuid primary key default gen_random_uuid(),
  ficha_id      uuid,                                   -- la ficha (deja de existir al aprobarse)
  orden_id      uuid references public.ordenes(id) on delete set null,
  resumen       text not null,                          -- fecha, quién y qué trabajo (para leerlo después de borrada)
  motivo        text not null check (length(btrim(motivo)) >= 3),
  pedido_por    uuid references public.usuarios(id) on delete set null,
  estado        text not null default 'pendiente' check (estado in ('pendiente','aprobado','rechazado')),
  resuelto_por  uuid references public.usuarios(id) on delete set null,
  resuelto_en   timestamptz,
  respuesta     text
);
select public._control('public.pedidos_borrado');
create index if not exists pedidos_borrado_estado on public.pedidos_borrado (estado, creado_en desc);
create unique index if not exists pedidos_borrado_uno on public.pedidos_borrado (ficha_id) where estado = 'pendiente';
alter table public.pedidos_borrado enable row level security;
select public._politica('ver', 'pedidos_borrado', 'select', 'pedido_por = auth.uid() or public.es(''jefe'')');
revoke insert, update, delete on public.pedidos_borrado from authenticated, anon;
grant select on public.pedidos_borrado to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.pedidos_borrado; exception when duplicate_object or undefined_object then null; end;
end $$;

-- Borra la ficha (la llama el jefe, directo o al aprobar). Devuelve las rutas de fotos y firma para que la app las borre.
create or replace function public._borrar_ficha(p_ficha uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare f public.fichas; o public.ordenes; rutas text[];
begin
  select * into f from public.fichas where id = p_ficha;
  if f.id is null then perform public._error('Esa intervención ya no existe.'); end if;
  select * into o from public.ordenes where id = f.orden_id for update;
  perform public._transicion(); perform public._aprueba(auth.uid());
  select coalesce(array_agg(ruta), '{}') into rutas from public.adjuntos where tabla = 'fichas' and registro_id = f.id;
  if f.firma_ruta is not null then rutas := rutas || f.firma_ruta; end if;
  delete from public.adjuntos where tabla = 'fichas' and registro_id = f.id;
  delete from public.fichas where id = f.id;
  -- Sin su ficha de cierre, la orden vuelve a «en curso»
  if f.es_cierre and o.estado in ('terminada','verificada','cerrada') then
    update public.ordenes set estado = 'en_curso', terminada_en = null, cerrada_en = null where id = o.id;
  end if;
  return rutas;
end $$;

create or replace function public._resumen_ficha(f public.fichas) returns text
language sql stable security definer set search_path = public as $$
  select to_char(f.hecho_en at time zone 'America/Argentina/Buenos_Aires', 'DD/MM/YYYY HH24:MI') || ' · '
    || coalesce((select 'OT-' || lpad(o.numero::text, 4, '0') || ' · ' || e.codigo from public.ordenes o join public.equipos e on e.id = o.equipo_id where o.id = f.orden_id), '')
    || ' · ' || coalesce((select nombre from public.usuarios where id = f.tecnico_id), (select nombre from public.proveedores where id = f.contratista_id), '—')
    || ' · ' || trim(to_char(f.horas, 'FM999990.##')) || ' h · ' || left(f.trabajo, 300)
$$;

-- Pedir el borrado (o borrar, si lo pide el jefe)
create or replace function public.pedir_borrar_ficha(p_ficha uuid, p_motivo text) returns text[]
language plpgsql security definer set search_path = public as $$
declare f public.fichas; o public.ordenes; pid uuid; rutas text[];
begin
  if not public.es('jefe','encargado','tecnico') then perform public._error('Solo mantenimiento puede pedir que se borre una intervención.'); end if;
  if coalesce(length(btrim(p_motivo)), 0) < 3 then perform public._error('Indicá por qué hay que borrarla.'); end if;
  select * into f from public.fichas where id = p_ficha;
  select * into o from public.ordenes where id = f.orden_id;
  if f.id is null or o.id is null or not public.veo_equipo(o.equipo_id) then perform public._error('No existe la intervención o no tenés acceso.'); end if;
  if public.es('jefe') then
    insert into public.pedidos_borrado (ficha_id, orden_id, resumen, motivo, pedido_por, estado, resuelto_por, resuelto_en)
    values (f.id, o.id, public._resumen_ficha(f), btrim(p_motivo), auth.uid(), 'aprobado', auth.uid(), now());
    return public._borrar_ficha(f.id);
  end if;
  if exists (select 1 from public.pedidos_borrado where ficha_id = f.id and estado = 'pendiente') then
    perform public._error('Ya hay un pedido para borrar esa intervención: lo tiene que resolver el jefe de mantenimiento.');
  end if;
  insert into public.pedidos_borrado (ficha_id, orden_id, resumen, motivo, pedido_por)
  values (f.id, o.id, public._resumen_ficha(f), btrim(p_motivo), auth.uid()) returning id into pid;
  perform public._avisar(array(select public._destinatarios(array['jefe'], array[]::uuid[], auth.uid())), 'pedido_borrado',
    'Piden borrar una intervención', (select nombre from public.usuarios where id = auth.uid()) || ': ' || btrim(p_motivo), '/intervenciones');
  return '{}';
end $$;

-- El jefe aprueba o rechaza
create or replace function public.resolver_borrado(p_pedido uuid, p_aprobar boolean, p_respuesta text default null) returns text[]
language plpgsql security definer set search_path = public as $$
declare pb public.pedidos_borrado; rutas text[] := '{}';
begin
  if not public.es('jefe') then perform public._error('Lo autoriza el jefe de mantenimiento.'); end if;
  select * into pb from public.pedidos_borrado where id = p_pedido for update;
  if pb.id is null then perform public._error('No existe el pedido.'); end if;
  if pb.estado <> 'pendiente' then perform public._error('El pedido ya fue resuelto.'); end if;
  if not p_aprobar and coalesce(btrim(p_respuesta), '') = '' then perform public._error('Indicá el motivo del rechazo.'); end if;
  if p_aprobar and exists (select 1 from public.fichas where id = pb.ficha_id) then rutas := public._borrar_ficha(pb.ficha_id); end if;
  update public.pedidos_borrado set estado = case when p_aprobar then 'aprobado' else 'rechazado' end,
    resuelto_por = auth.uid(), resuelto_en = now(), respuesta = nullif(btrim(p_respuesta), '') where id = p_pedido;
  if pb.pedido_por is not null then
    perform public._avisar(array[pb.pedido_por], 'pedido_borrado',
      case when p_aprobar then 'Se borró la intervención que pediste' else 'No se borró la intervención que pediste' end,
      coalesce(nullif(btrim(p_respuesta), ''), left(pb.resumen, 140)), '/intervenciones');
  end if;
  return rutas;
end $$;

revoke all on function public._borrar_ficha(uuid) from public, anon, authenticated;
revoke all on function public._resumen_ficha(public.fichas) from public, anon, authenticated;
revoke all on function public.pedir_borrar_ficha(uuid, text) from public, anon;
revoke all on function public.resolver_borrado(uuid, boolean, text) from public, anon;
grant execute on function public.pedir_borrar_ficha(uuid, text) to authenticated;
grant execute on function public.resolver_borrado(uuid, boolean, text) to authenticated;
