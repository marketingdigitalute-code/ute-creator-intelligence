-- Gestión de comentarios: "Marcar como gestionado" (se atendió por otra vía, era spam, no requería respuesta, etc.).
-- Solo se INSERTA (bitácora): el estado vigente es el último registro de cada publicación. Nadie borra ni edita.
-- Si después de marcarla llega un comentario nuevo, la publicación vuelve a quedar pendiente (lo calcula la app).
create table if not exists comment_handling (
  id bigint generated always as identity primary key,
  post_id text not null references posts(id) on delete cascade,
  action text not null check (action in ('gestionado', 'reabierto')),
  note text,
  at timestamptz not null default now(),
  by_user uuid default auth.uid(),
  by_name text
);
create index if not exists comment_handling_post on comment_handling(post_id, at desc);
alter table comment_handling enable row level security;
drop policy if exists "leer gestion comentarios" on comment_handling;
create policy "leer gestion comentarios" on comment_handling for select using (is_staff() or creator_sees_post(post_id));
drop policy if exists "registrar gestion comentarios" on comment_handling;
create policy "registrar gestion comentarios" on comment_handling for insert
  with check ((is_staff() or creator_sees_post(post_id)) and by_user = auth.uid());
grant select, insert on comment_handling to authenticated;
grant all on comment_handling to service_role;
