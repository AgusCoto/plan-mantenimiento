-- Informe semanal (lunes a domingo) para Dirección:
--   · el jefe lo revisa: corrige la descripción de cada falla y suma un comentario (queda como borrador);
--   · lo programa con día y hora: se guarda una copia fija, y eso es exactamente lo que se envía;
--   · a la hora elegida la base avisa a Dirección en la app y manda el mail con la función «informe-semanal».
-- Nada se envía sin que el jefe lo haya programado. Los viernes a las 15 se le recuerda si falta.

create table if not exists public.informes_semanales (
  id              uuid primary key default gen_random_uuid(),
  semana          date not null check (extract(isodow from semana) = 1),   -- el lunes
  empresa_id      uuid references public.empresas(id),                     -- vacío = todas
  estado          text not null default 'borrador' check (estado in ('borrador','programado','enviado')),
  comentario      text,
  textos          jsonb not null default '{}',   -- lo que el jefe corrigió de cada falla
  contenido       jsonb,                         -- copia fija de lo revisado
  destinatarios   text[] not null default '{}',
  enviar_en       timestamptz,
  enviado_en      timestamptz,
  mail_estado     text check (mail_estado in ('pendiente','enviado','error')),
  mail_intentos   int not null default 0,
  mail_tomado_en  timestamptz,
  mail_error      text
);
select public._control('public.informes_semanales');
create unique index if not exists informes_semanales_uno on public.informes_semanales (semana, coalesce(empresa_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- ¿Esta persona tiene acceso a lo que cubre el informe? (el de todas las empresas, solo quien accede a todas)
create or replace function public._accede_informe(p_usuario uuid, p_empresa uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.empresas e where (e.id = p_empresa or (p_empresa is null and e.activa))
    and not exists (select 1 from public.usuario_empresas ue where ue.usuario_id = p_usuario and ue.empresa_id = e.id))
$$;
create or replace function public.veo_informe(p_estado text, p_empresa uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.es('jefe') or (p_estado = 'enviado' and public.es('encargado','direccion') and public._accede_informe(auth.uid(), p_empresa))
$$;
alter table public.informes_semanales enable row level security;
select public._politica('ver', 'informes_semanales', 'select', 'public.veo_informe(estado, empresa_id)');
revoke insert, update, delete on public.informes_semanales from authenticated, anon;
grant select on public.informes_semanales to authenticated;
do $$ begin
  begin alter publication supabase_realtime add table public.informes_semanales; exception when duplicate_object or undefined_object then null; end;
end $$;

-- ---------- Lo que hace el jefe ----------
create or replace function public.guardar_informe(p_semana date, p_empresa uuid, p_comentario text, p_textos jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare i public.informes_semanales;
begin
  if not public.es('jefe') then perform public._error('El informe lo revisa el jefe de mantenimiento.'); end if;
  if jsonb_typeof(coalesce(p_textos, '{}')) <> 'object' or length(coalesce(p_textos, '{}')::text) > 300000 or length(p_comentario) > 5000 then
    perform public._error('El texto del informe es demasiado largo.'); end if;
  insert into public.informes_semanales (semana, empresa_id) values (p_semana, p_empresa) on conflict do nothing;
  select * into i from public.informes_semanales where semana = p_semana and empresa_id is not distinct from p_empresa for update;
  if i.estado = 'enviado' then perform public._error('Ese informe ya se envió.'); end if;
  if i.estado = 'programado' then perform public._error('Ese informe ya está programado. Para cambiarlo, tocá «Volver a revisar».'); end if;
  update public.informes_semanales set comentario = nullif(btrim(p_comentario), ''), textos = coalesce(p_textos, '{}') where id = i.id;
  return i.id;
end $$;

-- p_enviar_en vacío (o pasado) = enviar ahora. p_url: la dirección de la función de este proyecto.
create or replace function public.programar_informe(p_semana date, p_empresa uuid, p_comentario text, p_textos jsonb, p_contenido jsonb,
  p_destinatarios text[], p_enviar_en timestamptz default null, p_url text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; m text[]; x text;
begin
  v_id := public.guardar_informe(p_semana, p_empresa, p_comentario, p_textos);
  if p_contenido is null or jsonb_typeof(p_contenido) <> 'object' or length(p_contenido::text) > 1000000 then perform public._error('El informe está vacío o es demasiado grande.'); end if;
  if p_enviar_en > now() + interval '60 days' then perform public._error('Elegí una fecha dentro de los próximos 60 días.'); end if;
  select coalesce(array_agg(distinct lower(btrim(d))), '{}') into m from unnest(p_destinatarios) d where btrim(d) <> '';
  if cardinality(m) > 20 then perform public._error('Como mucho 20 destinatarios.'); end if;
  foreach x in array m loop
    if length(x) > 200 or x !~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$' then perform public._error('Este mail no parece válido: ' || x); end if;
  end loop;
  if p_url ~ '^https://[a-z0-9]+\.supabase\.co/functions/v1/informe-semanal$' then
    insert into public.servidor (clave, valor) values ('url_funcion_informe', p_url) on conflict (clave) do update set valor = excluded.valor;
  end if;
  update public.informes_semanales set estado = 'programado', contenido = p_contenido, destinatarios = m,
    enviar_en = greatest(coalesce(p_enviar_en, now()), now()), mail_estado = null, mail_intentos = 0, mail_tomado_en = null, mail_error = null where id = v_id;
  if coalesce(p_enviar_en, now()) <= now() then perform public.enviar_informes(); end if;
  return v_id;
end $$;

create or replace function public.desprogramar_informe(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es('jefe') then perform public._error('Lo cambia el jefe de mantenimiento.'); end if;
  update public.informes_semanales set estado = 'borrador', contenido = null, enviar_en = null where id = p_id and estado = 'programado';
  if not found then perform public._error('Ese informe ya no está programado: puede que ya se haya enviado.'); end if;
end $$;

create or replace function public.reintentar_informe(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es('jefe') then perform public._error('Lo reintenta el jefe de mantenimiento.'); end if;
  update public.informes_semanales set mail_estado = 'pendiente', mail_intentos = 0, mail_tomado_en = null, mail_error = null
   where id = p_id and estado = 'enviado' and mail_estado = 'error';
  if not found then perform public._error('Ese mail no está para reintentar.'); end if;
  perform public.enviar_informes();
end $$;

-- ---------- Envío (cada 5 minutos, o al tocar «Enviar ahora») ----------
create or replace function public.enviar_informes() returns int
language plpgsql security definer set search_path = public as $$
declare i record; n int := 0; v_url text; llamar boolean := false; motivo text;
begin
  for i in select * from public.informes_semanales where estado = 'programado' and enviar_en <= now() for update skip locked loop
    update public.informes_semanales set estado = 'enviado', enviado_en = now(), mail_estado = case when cardinality(i.destinatarios) > 0 then 'pendiente' end where id = i.id;
    perform public._avisar(array(select u.id from public.usuarios u where u.activo and u.perfil = 'direccion' and public._accede_informe(u.id, i.empresa_id)),
      'informe_semanal', 'Informe semanal de mantenimiento', 'Semana del ' || to_char(i.semana, 'DD/MM') || ' al ' || to_char(i.semana + 6, 'DD/MM/YYYY') || '. Tocá para verlo.',
      '/informe?semana=' || i.semana || coalesce('&empresa=' || i.empresa_id, ''));
    n := n + 1;
  end loop;

  select valor into v_url from public.servidor where clave = 'url_funcion_informe';
  for i in select * from public.informes_semanales where estado = 'enviado' and mail_estado = 'pendiente'
             and (mail_tomado_en is null or mail_tomado_en < now() - interval '2 minutes') for update skip locked loop
    if v_url is null or i.mail_intentos >= 5 then
      motivo := coalesce(i.mail_error, 'La función de envío «informe-semanal» no está instalada o no responde.');
      update public.informes_semanales set mail_estado = 'error', mail_error = motivo where id = i.id;
      perform public._avisar(array(select public._destinatarios(array['jefe'], array[]::uuid[])), 'informe_semanal', 'El informe semanal no salió por mail',
        'Dirección lo puede ver en la app. ' || left(motivo, 250), '/informe?semana=' || i.semana || coalesce('&empresa=' || i.empresa_id, ''));
    else
      update public.informes_semanales set mail_intentos = mail_intentos + 1 where id = i.id;
      llamar := true;
    end if;
  end loop;
  if llamar then
    begin
      execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type":"application/json"}''::jsonb, timeout_milliseconds := 20000)' using v_url;
    exception when others then raise warning 'No se pudo llamar a la función del informe: %', sqlerrm;
    end;
  end if;
  return n;
end $$;

-- La función «informe-semanal» (con la clave de servicio, que vive en Supabase) toma lo pendiente e informa cómo salió
create or replace function public.tomar_informes() returns setof public.informes_semanales
language sql security definer set search_path = public as $$
  update public.informes_semanales set mail_tomado_en = now()
   where id in (select id from public.informes_semanales where estado = 'enviado' and mail_estado = 'pendiente'
                 and (mail_tomado_en is null or mail_tomado_en < now() - interval '2 minutes') order by enviado_en limit 5 for update skip locked)
  returning *;
$$;
create or replace function public.resultado_informe(p_id uuid, p_error text default null) returns void
language sql security definer set search_path = public as $$
  update public.informes_semanales set mail_estado = case when p_error is null then 'enviado' else 'pendiente' end, mail_error = left(p_error, 400), mail_tomado_en = null
   where id = p_id and mail_estado = 'pendiente';
$$;

-- Recordatorio de los viernes, si nadie programó el informe de la semana
create or replace function public.recordar_informe() returns void
language plpgsql security definer set search_path = public as $$
declare lunes date := date_trunc('week', now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if exists (select 1 from public.informes_semanales where semana = lunes and estado <> 'borrador') then return; end if;
  perform public._avisar(array(select public._destinatarios(array['jefe'], array[]::uuid[])), 'informe_semanal', 'Revisá el informe de la semana',
    'Ya está armado. Revisalo y programá el envío a Dirección.', '/informe?semana=' || lunes);
end $$;

revoke all on function public._accede_informe(uuid, uuid) from public, anon, authenticated;
revoke all on function public.enviar_informes() from public, anon, authenticated;
revoke all on function public.recordar_informe() from public, anon, authenticated;
revoke all on function public.tomar_informes() from public, anon, authenticated;
revoke all on function public.resultado_informe(uuid, text) from public, anon, authenticated;
grant execute on function public.tomar_informes() to service_role;
grant execute on function public.resultado_informe(uuid, text) to service_role;
revoke all on function public.veo_informe(text, uuid) from public, anon;
revoke all on function public.guardar_informe(date, uuid, text, jsonb) from public, anon;
revoke all on function public.programar_informe(date, uuid, text, jsonb, jsonb, text[], timestamptz, text) from public, anon;
revoke all on function public.desprogramar_informe(uuid) from public, anon;
revoke all on function public.reintentar_informe(uuid) from public, anon;
grant execute on function public.veo_informe(text, uuid), public.guardar_informe(date, uuid, text, jsonb), public.desprogramar_informe(uuid), public.reintentar_informe(uuid),
  public.programar_informe(date, uuid, text, jsonb, jsonb, text[], timestamptz, text) to authenticated;

do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'cron' and p.proname = 'schedule') then
    perform cron.schedule('informe-semanal', '*/5 * * * *', 'select public.enviar_informes()');
    perform cron.schedule('informe-recordatorio', '0 18 * * 5', 'select public.recordar_informe()');   -- 18 UTC = viernes a las 15 de Argentina
  end if;
exception when others then raise notice 'No se pudo programar el informe semanal: %', sqlerrm;
end $$;
