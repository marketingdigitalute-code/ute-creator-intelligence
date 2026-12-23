-- Calendario: orden manual dentro del día y publicaciones multicuenta.
-- Solo AGREGA dos columnas vacías: no modifica ni borra ninguna pieza existente. Se puede ejecutar más de una vez.
alter table content_plan add column if not exists sort_order int;   -- posición dentro del día (null = ordenar por hora)
alter table content_plan add column if not exists multi_id uuid;    -- une las filas de una misma publicación en varias cuentas
create index if not exists content_plan_multi on content_plan(multi_id) where multi_id is not null;
notify pgrst, 'reload schema';
