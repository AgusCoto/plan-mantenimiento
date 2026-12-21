-- Las órdenes de trabajo también pueden ser predictivas (análisis de vibraciones, termografía, análisis de aceite,
-- ultrasonido…) o de calibración (instrumentos, balanzas, sensores, manómetros…).
-- Se reemplaza el control del tipo: correctiva, preventiva, predictiva, calibración o mejora.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.ordenes'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%tipo%correctiva%'
  loop
    execute format('alter table public.ordenes drop constraint %I', c);
  end loop;
end $$;
alter table public.ordenes add constraint ordenes_tipo_check check (tipo in ('correctiva','preventiva','predictiva','calibracion','mejora'));
