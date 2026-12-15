-- Planificación de contenido: cada pieza planeada (fecha, hora, red, cuenta, formato, copy y guion).
-- Es un plan de trabajo (se edita), no un dato histórico de métricas.
-- El equipo ve y edita todo; cada creador ve y edita solo lo de sus cuentas o lo que tenga a su nombre.
create table if not exists content_plan (
  id uuid primary key default gen_random_uuid(),
  creator_id text references creators(id) on delete set null,
  account_id text references social_accounts(id) on delete set null,
  unit_id text references units(id) on delete set null,
  platform text not null,
  format text,
  planned_date date not null,
  planned_time text,
  title text not null,
  copy text,
  script text,
  funnel_stage text check (funnel_stage in ('reconocimiento','consideracion','conversion','fidelizacion')),
  status text not null default 'idea' check (status in ('idea','borrador','aprobado','publicado')),
  post_id text references posts(id) on delete set null,
  created_by uuid default auth.uid(),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists content_plan_date on content_plan(planned_date);
alter table content_plan enable row level security;
create or replace function public.creator_owns_plan(p_creator text, p_account text) returns boolean language sql stable security definer set search_path = public as
$$ select public.my_creator() is not null and (p_creator = public.my_creator() or p_account in (select public.my_accounts())) $$;
drop policy if exists "leer plan" on content_plan;
create policy "leer plan" on content_plan for select using (is_staff() or creator_owns_plan(creator_id, account_id));
drop policy if exists "crear plan" on content_plan;
create policy "crear plan" on content_plan for insert with check (is_staff() or creator_owns_plan(creator_id, account_id));
drop policy if exists "editar plan" on content_plan;
create policy "editar plan" on content_plan for update using (is_staff() or creator_owns_plan(creator_id, account_id)) with check (is_staff() or creator_owns_plan(creator_id, account_id));
drop policy if exists "borrar plan" on content_plan;
create policy "borrar plan" on content_plan for delete using (is_staff() or creator_owns_plan(creator_id, account_id));
grant select, insert, update, delete on content_plan to authenticated;
grant all on content_plan to service_role;
-- Para filtrar comentarios por creador desde el super admin, el equipo lee las asignaciones (ya permitido) y la app las carga.

-- Objetivo e idea de contenido por pieza (presentación en tabla por semana)
alter table content_plan add column if not exists objective text;
alter table content_plan add column if not exists idea text;
