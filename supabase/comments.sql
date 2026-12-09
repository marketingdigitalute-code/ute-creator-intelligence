-- Comentarios por publicación (estado actual, lo reemplaza cada sincronización).
-- comments_top = comentarios de personas (sin los de la propia cuenta); answered = con al menos una respuesta de la cuenta.
create table if not exists post_comment_stats (
  post_id text primary key references posts(id) on delete cascade,
  comments_top int, answered int, unanswered int,
  last_comment_at timestamptz,
  checked_at timestamptz not null default now(),
  source source_t not null default 'api'
);
alter table post_comment_stats enable row level security;
drop policy if exists "leer post_comment_stats" on post_comment_stats;
create policy "leer post_comment_stats" on post_comment_stats for select using (is_member());
grant select on post_comment_stats to authenticated;
grant all on post_comment_stats to service_role;
