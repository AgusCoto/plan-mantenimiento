-- Flujo de la orden de trabajo:
--   1. se crea solo con el equipo y la falla;
--   2. se cargan fichas a medida que se trabaja;
--   3. el cierre no pide datos nuevos: suma horas y repuestos y lo firma el responsable del área.
-- Antes la firma se pedía solo en los equipos de criticidad alta y la causa era obligatoria al cerrar.

create or replace function public.orden_nueva() returns trigger
language plpgsql security definer set search_path = public as $$
declare e public.equipos; r public.reportes_falla;
begin
  select * into e from public.equipos where id = new.equipo_id;
  if e.estado = 'baja' and not (auth.uid() is null and current_setting('planta.carga_masiva', true) = '1') then
    raise exception 'El equipo % está dado de baja.', e.codigo;
  end if;
  if new.reporte_id is not null then
    select * into r from public.reportes_falla where id = new.reporte_id;
    if r.estado <> 'nuevo' then raise exception 'Ese reporte ya fue atendido.'; end if;
    new.parada := r.parada;
  end if;
  new.empresa_cargo_id := e.empresa_duena_id;          -- las reparaciones se cargan a la empresa dueña
  -- Toda orden se cierra con la firma del responsable del área (las cargas masivas, como los datos de ejemplo, siguen como antes).
  new.requiere_verificacion := case when auth.uid() is null and current_setting('planta.carga_masiva', true) = '1' then e.criticidad = 'alta' else true end;
  new.prioridad_calculada := public.prioridad_de(e.criticidad, new.parada);
  if auth.uid() is not null then
    if new.asignado_a is not null and not public._puede_trabajar(new.asignado_a, new.equipo_id) then
      raise exception 'Esa persona no puede trabajar en este equipo (no es de mantenimiento o no tiene acceso a su empresa).';
    end if;
    new.prioridad := new.prioridad_calculada; new.prioridad_por := null; new.prioridad_en := null;
    new.estado := case when new.asignado_a is not null or new.contratista_id is not null then 'asignada' else 'abierta' end;
    new.terminada_en := null; new.cerrada_en := null;
  end if;
  return new;
end $$;
drop trigger if exists b_nueva on public.ordenes;
create trigger b_nueva before insert on public.ordenes for each row execute function public.orden_nueva();

create or replace function public.ficha_nueva() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.ordenes;
begin
  if auth.uid() is null and current_setting('planta.carga_masiva', true) = '1' then return new; end if;
  select * into o from public.ordenes where id = new.orden_id for update;
  if o.estado in ('terminada','verificada','cerrada','anulada') then
    raise exception 'La orden ya está %: no se cargan más fichas.', o.estado using errcode = '42501';
  end if;
  if auth.uid() is not null then
    if new.contratista_id is not null then
      if not public.es('jefe') then raise exception 'El trabajo de un contratista lo carga el jefe de mantenimiento.' using errcode = '42501'; end if;
      new.tecnico_id := null;
    else
      new.tecnico_id := auth.uid();
    end if;
  end if;
  if new.es_cierre then
    -- La causa es opcional. Sin fichas anteriores, la de cierre tiene que contar el trabajo (lo controla el largo de «trabajo»).
    if o.requiere_verificacion and (coalesce(btrim(new.supervisor_nombre), '') = '' or new.firma_ruta is null) then
      raise exception 'Falta la firma del responsable del área para cerrar la orden.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists b_ficha on public.fichas;
create trigger b_ficha before insert on public.fichas for each row execute function public.ficha_nueva();

-- Las órdenes que siguen abiertas también se cierran con firma.
select public._transicion();
update public.ordenes set requiere_verificacion = true
 where not requiere_verificacion and estado in ('abierta','asignada','esperando_repuesto','en_curso');
