-- Recuperar la contraseña con el mail de cada usuario.
-- Se sigue ingresando con el usuario (el email interno usuario@cuentas.mantenimiento.app no cambia).
-- Cada uno carga su mail en «Mi cuenta» (o lo carga el jefe en Usuarios). En «Olvidé mi contraseña»:
--   · si tiene mail, la función «recuperar-clave» le manda un enlace (vence en 1 hora, sirve una vez);
--   · si no tiene, le llega el aviso al jefe como antes.
-- Los mails solo los ven la propia persona y el jefe.

create table if not exists public.mails_usuarios (
  usuario_id     uuid primary key references public.usuarios(id) on delete cascade,
  email          text not null,
  actualizado_en timestamptz not null default now()
);
create unique index if not exists mails_usuarios_email on public.mails_usuarios (lower(email));
alter table public.mails_usuarios enable row level security;
select public._politica('ver', 'mails_usuarios', 'select', $q$ usuario_id = auth.uid() or public.es('jefe') $q$, null);

-- Enlaces de recuperación: se guarda solo el hash del código; nadie los lee desde la app
create table if not exists public.recuperaciones_clave (
  token_hash text primary key,
  usuario_id uuid not null references public.usuarios(id) on delete cascade,
  creado_en  timestamptz not null default now(),
  vence_en   timestamptz not null,
  usado_en   timestamptz
);
create index if not exists recuperaciones_clave_usuario on public.recuperaciones_clave (usuario_id, creado_en);
alter table public.recuperaciones_clave enable row level security;

-- Cargar o borrar el mail (vacío = borrar). Lo hace la propia persona o el jefe.
create or replace function public.poner_mail(p_usuario uuid, p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare e text := lower(btrim(coalesce(p_email, '')));
begin
  if auth.uid() is null or not (p_usuario = auth.uid() or public.es('jefe')) then
    perform public._error('Solo podés cambiar tu propio mail.');
  end if;
  if e = '' then delete from public.mails_usuarios where usuario_id = p_usuario; return; end if;
  if length(e) > 200 or e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then perform public._error('Ese mail no parece válido.'); end if;
  if e like '%@cuentas.mantenimiento.app' then perform public._error('Poné un mail real, al que te lleguen los correos.'); end if;
  if exists (select 1 from public.mails_usuarios where lower(email) = e and usuario_id <> p_usuario) then
    perform public._error('Ese mail ya lo tiene otro usuario.');
  end if;
  insert into public.mails_usuarios (usuario_id, email) values (p_usuario, e)
  on conflict (usuario_id) do update set email = excluded.email, actualizado_en = now();
end $$;

-- «Olvidé mi contraseña» también acepta el mail en lugar del usuario
create or replace function public.pedir_nueva_clave(p_usuario text)
returns void language plpgsql security definer set search_path = public as $$
declare u public.usuarios; x text := lower(btrim(coalesce(p_usuario, '')));
begin
  if (select count(*) from public.pedidos_clave where creado_en > now() - interval '1 hour') >= 30 then return; end if;
  select us.* into u from public.usuarios us
   where (us.usuario = x or us.id = (select m.usuario_id from public.mails_usuarios m where lower(m.email) = x))
     and us.activo and not coalesce(us.eliminado, false)
   limit 1;
  if not found then return; end if;
  if exists (select 1 from public.pedidos_clave where usuario_id = u.id and atendido_en is null and creado_en > now() - interval '1 hour') then return; end if;
  insert into public.pedidos_clave (usuario_id) values (u.id);
  perform public._avisar(array(select public._destinatarios(array['jefe'], array[]::uuid[], u.id)), 'pedido_clave',
    u.nombre || ' olvidó su contraseña',
    'Pidió una contraseña nueva desde la pantalla de ingreso (usuario «' || u.usuario || '»). Ponésela en Usuarios → Contraseña y pasásela en persona.',
    '/usuarios');
end $$;

-- La usa solo la función «recuperar-clave» (con la clave de servicio, que vive en Supabase).
-- Si la persona tiene mail, crea un enlace y devuelve a dónde mandarlo; si no, avisa al jefe y no devuelve nada.
create or replace function public.preparar_recuperacion(p_usuario text)
returns table (email text, nombre text, usuario text, token text)
language plpgsql security definer set search_path = public, extensions as $$
declare u public.usuarios; x text := lower(btrim(coalesce(p_usuario, ''))); m text; t text;
begin
  if x = '' then return; end if;
  -- Frenos contra abusos: 50 enlaces por hora en total y 3 por persona
  if (select count(*) from public.recuperaciones_clave where creado_en > now() - interval '1 hour') >= 50 then return; end if;
  select us.* into u from public.usuarios us
   where (us.usuario = x or us.id = (select mu.usuario_id from public.mails_usuarios mu where lower(mu.email) = x))
     and us.activo and not coalesce(us.eliminado, false)
   limit 1;
  if not found then return; end if;
  select mu.email into m from public.mails_usuarios mu where mu.usuario_id = u.id;
  if m is null then perform public.pedir_nueva_clave(u.usuario); return; end if;
  if (select count(*) from public.recuperaciones_clave r where r.usuario_id = u.id and r.creado_en > now() - interval '1 hour') >= 3 then return; end if;
  t := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.recuperaciones_clave (token_hash, usuario_id, vence_en)
  values (encode(extensions.digest(t, 'sha256'), 'hex'), u.id, now() + interval '1 hour');
  return query select m, u.nombre, u.usuario, t;
end $$;

-- Desde el enlace del mail: pone la contraseña nueva (sin sesión). Devuelve el usuario para ingresar.
create or replace function public.recuperar_clave(p_token text, p_clave text)
returns text language plpgsql security definer set search_path = public, extensions, auth as $$
declare r public.recuperaciones_clave; u public.usuarios;
begin
  if length(coalesce(p_clave, '')) < 8 then perform public._error('La contraseña tiene que tener al menos 8 caracteres.'); end if;
  select * into r from public.recuperaciones_clave
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex') and usado_en is null and vence_en > now()
   for update;
  if not found then perform public._error('El enlace venció o ya se usó. Pedí uno nuevo desde «Olvidé mi contraseña».'); end if;
  select * into u from public.usuarios where id = r.usuario_id and activo and not coalesce(eliminado, false);
  if not found then perform public._error('Este usuario está desactivado. Hablá con el jefe de mantenimiento.'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf', 10)), updated_at = now() where id = u.id;
  delete from auth.sessions where user_id = u.id;
  -- El enlace usado y los demás que haya pedido quedan sin efecto
  update public.recuperaciones_clave set usado_en = now() where usuario_id = u.id and usado_en is null;
  update public.pedidos_clave set atendido_en = now() where usuario_id = u.id and atendido_en is null;
  update public.usuarios set modificado_en = now() where id = u.id;
  return u.usuario;
end $$;

do $$ begin
  begin alter publication supabase_realtime add table public.mails_usuarios; exception when duplicate_object or undefined_object then null; end;
end $$;

revoke all on public.recuperaciones_clave from anon, authenticated;
revoke execute on function public.poner_mail(uuid, text) from public, anon;
grant execute on function public.poner_mail(uuid, text) to authenticated;
revoke execute on function public.pedir_nueva_clave(text) from public;
grant execute on function public.pedir_nueva_clave(text) to anon, authenticated;
revoke execute on function public.preparar_recuperacion(text) from public, anon, authenticated;
grant execute on function public.preparar_recuperacion(text) to service_role;
revoke execute on function public.recuperar_clave(text, text) from public;
grant execute on function public.recuperar_clave(text, text) to anon, authenticated;
