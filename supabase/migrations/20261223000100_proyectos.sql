-- Proyectos de desarrollo o construcción (parque solar, encajadora, llenado de químicos…):
--   · averiguaciones: mails, llamadas, cotizaciones, hojas de datos, planos, fotos y enlaces, con sus archivos;
--   · proveedores contactados y en qué quedó cada uno (son los mismos de «Proveedores y contratistas»);
--   · presupuesto por renglones, con alternativas para comparar;
--   · una presentación para Dirección, que sale de lo anterior.
-- Los carga el jefe. Dirección ve solo los proyectos compartidos y, de las averiguaciones, solo las destacadas.

create table if not exists public.proyectos (
  id              uuid primary key default gen_random_uuid(),
  nombre          text not null check (length(btrim(nombre)) between 2 and 120),
  objetivo        text,
  empresa_id      uuid references public.empresas(id),          -- vacío = todo el grupo
  estado          text not null default 'averiguando' check (estado in ('idea','averiguando','presupuestado','presentado','aprobado','en_obra','terminado','pausado')),
  fecha_objetivo  date,
  moneda          text not null default 'USD' check (moneda in ('ARS','USD')),   -- en la que se muestran los totales
  dolar           numeric check (dolar > 0),                    -- pesos por dólar, para sumar renglones en distinta moneda
  imprevistos     numeric not null default 10 check (imprevistos between 0 and 100),
  opcion_elegida  text,
  presentacion    jsonb not null default '{}',
  compartido      boolean not null default false
);
create table if not exists public.proyecto_averiguaciones (
  id            uuid primary key default gen_random_uuid(),
  proyecto_id   uuid not null references public.proyectos(id) on delete cascade,
  tipo          text not null check (tipo in ('mail','llamada','visita','cotizacion','hoja_datos','plano','foto','enlace','nota')),
  titulo        text not null check (length(btrim(titulo)) >= 2),
  detalle       text,
  fecha         date not null default current_date,
  proveedor_id  uuid references public.proveedores(id),
  url           text check (url is null or url ~* '^https?://'),
  archivos      jsonb not null default '[]' check (jsonb_typeof(archivos) = 'array'),   -- [{ruta, nombre, mime, bytes}]
  destacada     boolean not null default false
);
create table if not exists public.proyecto_proveedores (
  id            uuid primary key default gen_random_uuid(),
  proyecto_id   uuid not null references public.proyectos(id) on delete cascade,
  proveedor_id  uuid not null references public.proveedores(id),
  estado        text not null default 'contactado' check (estado in ('por_contactar','contactado','esperando','cotizo','elegido','descartado')),
  notas         text,
  unique (proyecto_id, proveedor_id)
);
create table if not exists public.proyecto_costos (
  id            uuid primary key default gen_random_uuid(),
  proyecto_id   uuid not null references public.proyectos(id) on delete cascade,
  opcion        text,                                           -- vacío = común a todas las alternativas
  rubro         text,
  descripcion   text not null check (length(btrim(descripcion)) >= 2),
  cantidad      numeric not null default 1 check (cantidad > 0),
  unidad        text,
  precio        numeric not null default 0 check (precio >= 0), -- unitario, sin IVA
  moneda        text not null default 'USD' check (moneda in ('ARS','USD')),
  iva           numeric not null default 21 check (iva between 0 and 100),
  proveedor_id  uuid references public.proveedores(id)
);
create index if not exists proyecto_averiguaciones_p on public.proyecto_averiguaciones (proyecto_id, fecha desc);
create index if not exists proyecto_costos_p on public.proyecto_costos (proyecto_id);

create or replace function public.ve_proyecto(p_proyecto uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.es('jefe') or (public.es('direccion') and exists (select 1 from public.proyectos p where p.id = p_proyecto and p.compartido
    and (p.empresa_id is null or public.mi_empresa(p.empresa_id))))
$$;
create or replace function public.ve_archivo_proyecto(p_ruta text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.es('jefe') or exists (select 1 from public.proyecto_averiguaciones a where a.destacada and public.ve_proyecto(a.proyecto_id)
    and a.archivos @> jsonb_build_array(jsonb_build_object('ruta', p_ruta)))
$$;
revoke all on function public.ve_proyecto(uuid), public.ve_archivo_proyecto(text) from public, anon;
grant execute on function public.ve_proyecto(uuid), public.ve_archivo_proyecto(text) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['proyectos','proyecto_averiguaciones','proyecto_proveedores','proyecto_costos'] loop
    perform public._control(('public.' || t)::regclass);
    execute format('alter table public.%I enable row level security', t);
    perform public._politica('crear', t, 'insert', null, 'public.es(''jefe'')');
    perform public._politica('modificar', t, 'update', 'public.es(''jefe'')', 'public.es(''jefe'')');
    perform public._politica('borrar', t, 'delete', 'public.es(''jefe'')');
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object or undefined_object then null; end;
  end loop;
end $$;
-- Con el id de la fila nueva todavía no se puede consultar la tabla: el jefe la ve directamente
select public._politica('ver', 'proyectos', 'select', 'public.es(''jefe'') or public.ve_proyecto(id)');
select public._politica('ver', 'proyecto_averiguaciones', 'select', 'public.es(''jefe'') or (destacada and public.ve_proyecto(proyecto_id))');
select public._politica('ver', 'proyecto_proveedores', 'select', 'public.ve_proyecto(proyecto_id)');
select public._politica('ver', 'proyecto_costos', 'select', 'public.ve_proyecto(proyecto_id)');

-- Al compartirlo, Dirección recibe el aviso
create or replace function public.avisar_proyecto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.compartido and not old.compartido then
    perform public._avisar(array(select u.id from public.usuarios u where u.activo and u.perfil = 'direccion' and (new.empresa_id is null
        or exists (select 1 from public.usuario_empresas ue where ue.usuario_id = u.id and ue.empresa_id = new.empresa_id))),
      'proyecto', 'Proyecto para ver: ' || new.nombre, coalesce(left(new.objetivo, 200), 'Tocá para ver la presentación.'), '/proyectos/' || new.id);
  end if;
  return null;
end $$;
revoke all on function public.avisar_proyecto() from public, anon, authenticated;
drop trigger if exists d_avisar on public.proyectos;
create trigger d_avisar after update of compartido on public.proyectos for each row execute function public.avisar_proyecto();

-- ---------- Archivos (privados): proyectos/<proyecto>/<archivo> ----------
insert into storage.buckets (id, name, public, file_size_limit) values ('proyectos', 'proyectos', false, 52428800) on conflict (id) do nothing;
-- (se crean solo si faltan: así se puede volver a correr sin ser dueño de storage.objects)
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mant_proyectos_ver') then
    create policy mant_proyectos_ver on storage.objects for select to authenticated using (bucket_id = 'proyectos' and public.ve_archivo_proyecto(name));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mant_proyectos_subir') then
    create policy mant_proyectos_subir on storage.objects for insert to authenticated with check (bucket_id = 'proyectos' and public.es('jefe'));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'mant_proyectos_borrar') then
    create policy mant_proyectos_borrar on storage.objects for delete to authenticated using (bucket_id = 'proyectos' and public.es('jefe'));
  end if;
end $$;
