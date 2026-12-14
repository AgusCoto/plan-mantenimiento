-- «Olvidé mi contraseña»: desde la pantalla de ingreso, sin sesión, la persona pide una contraseña nueva.
-- Los usuarios no tienen email real (usuario@cuentas.mantenimiento.app), así que no se manda un enlace:
-- le llega un aviso al jefe de mantenimiento, que pone la contraseña nueva desde Usuarios → «Contraseña».
-- La respuesta es siempre la misma, exista o no el usuario, para no revelar qué usuarios hay.

create table if not exists public.pedidos_clave (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios(id) on delete cascade,
  creado_en   timestamptz not null default now(),
  atendido_en timestamptz
);
create index if not exists pedidos_clave_pend on public.pedidos_clave (usuario_id) where atendido_en is null;

alter table public.pedidos_clave enable row level security;
-- Solo el jefe los ve; se crean y se cierran únicamente con las funciones de abajo
select public._politica('ver', 'pedidos_clave', 'select', $q$ public.es('jefe') $q$, null);

create or replace function public.pedir_nueva_clave(p_usuario text)
returns void language plpgsql security definer set search_path = public as $$
declare u public.usuarios;
begin
  -- Freno contra abusos: pocos pedidos por hora en total
  if (select count(*) from public.pedidos_clave where creado_en > now() - interval '1 hour') >= 30 then return; end if;
  select * into u from public.usuarios
   where usuario = lower(btrim(coalesce(p_usuario, ''))) and activo and not coalesce(eliminado, false);
  if not found then return; end if;
  -- Un pedido pendiente por persona: si ya pidió en la última hora no se vuelve a avisar
  if exists (select 1 from public.pedidos_clave where usuario_id = u.id and atendido_en is null and creado_en > now() - interval '1 hour') then return; end if;
  insert into public.pedidos_clave (usuario_id) values (u.id);
  perform public._avisar(array(select public._destinatarios(array['jefe'], array[]::uuid[], u.id)), 'pedido_clave',
    u.nombre || ' olvidó su contraseña',
    'Pidió una contraseña nueva desde la pantalla de ingreso (usuario «' || u.usuario || '»). Ponésela en Usuarios → Contraseña y pasásela en persona.',
    '/usuarios');
end $$;

-- Al poner la contraseña nueva, el pedido queda atendido
create or replace function public.restablecer_clave(p_id uuid, p_clave text)
returns void language plpgsql security definer set search_path = public, extensions, auth as $$
begin
  if not public.es('jefe') or p_id = auth.uid() then perform public._error('No podés cambiar la contraseña de ese usuario (la tuya se cambia en «Mi cuenta»).'); end if;
  if length(coalesce(p_clave, '')) < 8 then perform public._error('La contraseña tiene que tener al menos 8 caracteres.'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_clave, extensions.gen_salt('bf', 10)), updated_at = now() where id = p_id;
  delete from auth.sessions where user_id = p_id;
  update public.usuarios set modificado_en = now() where id = p_id;
  update public.pedidos_clave set atendido_en = now() where usuario_id = p_id and atendido_en is null;
end $$;

-- El jefe puede descartar un pedido (por ejemplo, si la persona se acordó)
create or replace function public.descartar_pedido_clave(p_usuario uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es('jefe') then perform public._error('Los pedidos de contraseña los atiende el jefe de mantenimiento.'); end if;
  update public.pedidos_clave set atendido_en = now() where usuario_id = p_usuario and atendido_en is null;
end $$;

do $$ begin
  begin alter publication supabase_realtime add table public.pedidos_clave; exception when duplicate_object or undefined_object then null; end;
end $$;

revoke execute on function public.pedir_nueva_clave(text) from public;
grant execute on function public.pedir_nueva_clave(text) to anon, authenticated;
revoke execute on function public.restablecer_clave(uuid, text) from public, anon;
grant execute on function public.restablecer_clave(uuid, text) to authenticated;
revoke execute on function public.descartar_pedido_clave(uuid) from public, anon;
grant execute on function public.descartar_pedido_clave(uuid) to authenticated;
