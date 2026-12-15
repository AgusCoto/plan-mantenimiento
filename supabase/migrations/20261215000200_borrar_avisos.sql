-- Cada uno puede borrar sus avisos de la campanita (de a uno, los leídos o todos).
-- Solo los propios: el resto sigue igual. Si se borra uno que todavía no salió como notificación, ya no se manda.
select public._politica('borrar', 'avisos', 'delete', 'usuario_id = auth.uid()');
grant delete on public.avisos to authenticated;
