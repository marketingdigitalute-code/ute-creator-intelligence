-- Datos generales de cada plan mensual (uno por creador y mes): objetivos, etapa del embudo y su enfoque,
-- pilares (tipos de contenido), KPIs y referencias. Es un documento de trabajo: se edita.
create table if not exists plan_briefs (
  id uuid primary key default gen_random_uuid(),
  creator_id text references creators(id),
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  title text,
  objectives jsonb not null default '[]'::jsonb,   -- [{title, text}]
  stage text,                                      -- reconocimiento | consideracion | conversion | fidelizacion
  stage_focus jsonb not null default '[]'::jsonb,  -- [{title, text}]
  pillars jsonb not null default '[]'::jsonb,      -- [{name, text}]
  kpis jsonb not null default '[]'::jsonb,         -- [text]
  refs jsonb not null default '[]'::jsonb,         -- [{pillar, url, note}]
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_by_name text,
  updated_by_name text,
  unique (creator_id, month)
);
alter table plan_briefs enable row level security;
drop policy if exists "leer brief" on plan_briefs;
create policy "leer brief" on plan_briefs for select using (public.is_staff() or creator_id = public.my_creator());
drop policy if exists "crear brief" on plan_briefs;
create policy "crear brief" on plan_briefs for insert with check (public.is_staff() or creator_id = public.my_creator());
drop policy if exists "editar brief" on plan_briefs;
create policy "editar brief" on plan_briefs for update using (public.is_staff() or creator_id = public.my_creator()) with check (public.is_staff() or creator_id = public.my_creator());
drop policy if exists "borrar brief" on plan_briefs;
create policy "borrar brief" on plan_briefs for delete using (public.is_staff() or creator_id = public.my_creator());
grant select, insert, update, delete on plan_briefs to authenticated;
grant all on plan_briefs to service_role;
