-- =====================================================================
-- ARTI (antes UTE Creator Intelligence) · Esquema PostgreSQL para Supabase
-- Ejecutar en: Supabase > SQL Editor (una sola vez, en orden).
-- Principios:
--   * NULL = dato no disponible. 0 = valor cero real. Nunca se rellena con 0.
--   * Ninguna importación sobrescribe datos: cada carga crea filas nuevas
--     ligadas a su registro en `imports`; los duplicados se detectan por
--     claves naturales (dedupe_key) y se omiten, no se reemplazan.
--   * Las métricas de publicaciones se guardan como capturas (snapshots)
--     con fecha de captura: el valor vigente es la última captura.
--   * Los seguidores se guardan como valor acumulado en una fecha de corte,
--     con ganados/perdidos del intervalo terminado en esa fecha.
--   * Los tokens de Meta/TikTok viven solo en `integration_credentials`,
--     sin política de lectura para usuarios: solo las Edge Functions
--     (service_role) los leen.
-- =====================================================================

-- gen_random_uuid() es nativo desde PostgreSQL 13 (no requiere extensiones).

-- ---------- Tipos ----------
do $$ begin
  create type platform_t as enum ('instagram','facebook','tiktok');
exception when duplicate_object then null; end $$;
do $$ begin
  create type source_t as enum ('demo','import','api','manual');
exception when duplicate_object then null; end $$;
do $$ begin
  create type validation_t as enum ('pendiente','validado','con_advertencias','rechazado');
exception when duplicate_object then null; end $$;
do $$ begin
  create type role_t as enum ('admin','analista');
exception when duplicate_object then null; end $$;

-- ---------- Usuarios y roles ----------
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role role_t not null default 'analista',
  created_at timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid());
$$;

-- Crea el perfil (rol analista) al registrarse un usuario.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, full_name) values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.email))
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- Estructura institucional (editable) ----------
create table if not exists units (
  id text primary key,
  name text not null,
  type text not null check (type in ('institucional','facultad','posgrado','educacion_continua','otra')),
  parent_id text references units(id),
  color text,
  active boolean not null default true,
  source source_t not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists creators (
  id text primary key,
  name text not null,
  photo_url text,
  handles jsonb not null default '{}'::jsonb,   -- {"instagram":"@x","tiktok":"@y"}
  links jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  source source_t not null default 'manual',
  created_at timestamptz not null default now()
);

-- Asignación histórica creador ↔ unidad. Reasignar = cerrar (end_date) y abrir otra.
create table if not exists creator_assignments (
  id text primary key default gen_random_uuid()::text,
  creator_id text not null references creators(id),
  unit_id text not null references units(id),
  start_date date not null,
  end_date date,
  source source_t not null default 'manual',
  created_at timestamptz not null default now()
);

-- Cuentas sociales: institucionales o personales de creadores.
create table if not exists social_accounts (
  id text primary key,
  platform platform_t not null,
  handle text not null,
  owner_type text not null check (owner_type in ('institucional','creador')),
  unit_id text references units(id),
  creator_id text references creators(id),
  external_id text,                 -- ig_user_id / page_id / tiktok open_id
  api_enabled boolean not null default false,
  source source_t not null default 'manual',
  unique(platform, handle)
);

-- ---------- Fuentes e importaciones ----------
create table if not exists data_sources (
  id text primary key,              -- 'import_xlsx','import_csv','meta_graph','tiktok_business','demo'
  name text not null,
  kind source_t not null,
  notes text
);

create table if not exists imports (
  id text primary key default gen_random_uuid()::text,
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id),
  user_name text,
  dataset text not null,            -- seguidores | publicaciones | creadores | audiencias | campanas
  platform platform_t,
  period_from date,
  period_to date,
  source_id text references data_sources(id),
  source source_t not null default 'import',
  file_name text,
  status validation_t not null default 'pendiente',
  rows_total int, rows_ok int, rows_duplicated int, rows_error int, rows_skipped int,
  column_mapping jsonb,
  raw_rows jsonb,                   -- conserva el archivo original fila a fila
  notes text
);

-- ---------- Publicaciones y métricas ----------
create table if not exists posts (
  id text primary key,
  external_id text,
  url text,
  platform platform_t not null,
  account_id text references social_accounts(id),
  creator_id text references creators(id),
  unit_id text references units(id), -- unidad al momento de publicar (conserva histórico)
  campaign_id text,
  published_at date not null,
  published_time text check (published_time ~ '^[0-2][0-9]:[0-5][0-9]$'), -- hora local Ecuador HH:MM; null si la fuente no la entrega
  title text,
  topic text,
  objective text,
  funnel_stage text check (funnel_stage in ('reconocimiento','consideracion','conversion','fidelizacion')),
  format text check (format in ('reel','video','carrusel','imagen','tiktok','historia','otro')),
  duration_s numeric,
  thumbnail_url text,
  source source_t not null,
  import_id text references imports(id),
  dedupe_key text unique,           -- platform|external_id  o  platform|url
  created_at timestamptz not null default now()
);

create table if not exists post_metrics (
  id text primary key default gen_random_uuid()::text,
  post_id text not null references posts(id) on delete cascade,
  captured_at date not null,
  reach bigint, impressions bigint, views bigint, views_3s bigint,
  avg_watch_s numeric, total_watch_s numeric, completion_rate numeric,
  likes bigint, comments bigint, shares bigint, saves bigint,
  profile_visits bigint, clicks bigint, leads bigint, conversions bigint,
  follows bigint,
  source source_t not null,
  import_id text references imports(id),
  validation validation_t not null default 'validado',
  unique(post_id, captured_at, source)
);

-- Histórico de cuentas (valor acumulado a una fecha de corte).
create table if not exists account_snapshots (
  id text primary key default gen_random_uuid()::text,
  account_id text not null references social_accounts(id),
  date date not null,               -- fecha de corte
  followers bigint,                 -- seguidores a esa fecha
  gained bigint, lost bigint,       -- del intervalo que termina en `date`
  profile_visits bigint, website_clicks bigint,
  account_reach bigint,             -- alcance único del intervalo (NO sumable entre intervalos)
  leads bigint,
  source source_t not null,
  import_id text references imports(id),
  validation validation_t not null default 'validado',
  unique(account_id, date, source)
);

-- Audiencias: distribución porcentual por dimensión.
create table if not exists audiences (
  id text primary key default gen_random_uuid()::text,
  account_id text not null references social_accounts(id),
  date date not null,
  audience_type text not null check (audience_type in ('seguidores','alcanzada','interaccion')),
  dimension text not null check (dimension in ('pais','provincia','ciudad','edad','genero','edad_genero')),
  key text not null,
  value_pct numeric,                -- 0–100
  source source_t not null,
  import_id text references imports(id),
  unique(account_id, date, audience_type, dimension, key, source)
);

-- ---------- Campañas y activaciones ----------
create table if not exists campaigns (
  id text primary key,
  name text not null,
  objective text,
  unit_id text references units(id),
  start_date date not null,
  end_date date not null,
  platforms platform_t[] default '{}',
  investment numeric,
  success_kpis text,
  creator_ids text[] default '{}',
  source source_t not null default 'manual',
  created_at timestamptz not null default now()
);
create table if not exists activations (
  id text primary key default gen_random_uuid()::text,
  campaign_id text not null references campaigns(id) on delete cascade,
  creator_id text references creators(id),
  post_id text references posts(id),
  activation_date date
);

-- ---------- Integraciones (solo servidor) ----------
create table if not exists integration_credentials (
  id text primary key,              -- 'meta' | 'tiktok:<open_id>' (una fila por cuenta)
  access_token text not null,
  refresh_token text,
  expires_at timestamptz,
  meta jsonb default '{}'::jsonb,   -- page_ids, ig_user_ids, business ids
  updated_at timestamptz not null default now()
);
create table if not exists sync_runs (
  id text primary key default gen_random_uuid()::text,
  provider text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',
  detail jsonb
);

-- ---------- Índices ----------
create index if not exists posts_pub_idx on posts(published_at);
create index if not exists posts_creator_idx on posts(creator_id);
create index if not exists posts_unit_idx on posts(unit_id);
create index if not exists pm_post_idx on post_metrics(post_id, captured_at desc);
create index if not exists snap_idx on account_snapshots(account_id, date);

-- Vista: última captura por publicación.
create or replace view post_latest_metrics as
select distinct on (post_id) * from post_metrics order by post_id, captured_at desc;

-- ---------- Seguridad: RLS ----------
alter table profiles enable row level security;
alter table units enable row level security;
alter table creators enable row level security;
alter table creator_assignments enable row level security;
alter table social_accounts enable row level security;
alter table data_sources enable row level security;
alter table imports enable row level security;
alter table posts enable row level security;
alter table post_metrics enable row level security;
alter table account_snapshots enable row level security;
alter table audiences enable row level security;
alter table campaigns enable row level security;
alter table activations enable row level security;
alter table integration_credentials enable row level security;
alter table sync_runs enable row level security;
-- integration_credentials: SIN políticas => ningún usuario la lee ni escribe; solo service_role.

create policy "perfil propio o admin" on profiles for select using (id = auth.uid() or is_admin());
create policy "admin gestiona perfiles" on profiles for update using (is_admin());

-- Lectura para cualquier miembro; escritura de datos para miembros (importar);
-- estructura y borrado solo admin.
do $$
declare t text;
begin
  foreach t in array array['units','creators','creator_assignments','social_accounts','data_sources','campaigns','activations'] loop
    execute format('create policy "leer %1$s" on %1$s for select using (is_member())', t);
    execute format('create policy "admin escribe %1$s" on %1$s for all using (is_admin()) with check (is_admin())', t);
  end loop;
  foreach t in array array['imports','posts','post_metrics','account_snapshots','audiences'] loop
    execute format('create policy "leer %1$s" on %1$s for select using (is_member())', t);
    execute format('create policy "miembro inserta %1$s" on %1$s for insert with check (is_member())', t);
    execute format('create policy "admin modifica %1$s" on %1$s for update using (is_admin())', t);
    execute format('create policy "admin borra %1$s" on %1$s for delete using (is_admin())', t);
  end loop;
end $$;
create policy "leer sync_runs" on sync_runs for select using (is_member());

insert into data_sources(id,name,kind,notes) values
 ('demo','Datos DEMO (ficticios)','demo','Solo para pruebas. Eliminar antes de usar en producción.'),
 ('import_xlsx','Importación Excel','import',null),
 ('import_csv','Importación CSV','import',null),
 ('meta_graph','Meta Graph API (Instagram + Facebook)','api','Edge Function meta-sync'),
 ('tiktok_business','TikTok API for Business','api','Edge Function tiktok-sync')
on conflict do nothing;

-- Para nombrar al primer administrador (reemplace el correo):
-- update profiles set role='admin' where id = (select id from auth.users where email='correo@ute.edu.ec');


-- =====================================================================
-- Migración para instalaciones previas: hora de publicación
-- =====================================================================
alter table posts add column if not exists published_time text;
alter table posts add column if not exists funnel_stage text check (funnel_stage in ('reconocimiento','consideracion','conversion','fidelizacion'));

-- =====================================================================
-- Clasificación de publicaciones (creador y etapa del embudo) por cualquier miembro.
-- Solo cambia esos dos campos y deja constancia de quién, cuándo y el valor anterior.
-- =====================================================================
create table if not exists post_classification_log (
  id bigint generated always as identity primary key,
  post_id text not null references posts(id) on delete cascade,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id),
  old_creator_id text, new_creator_id text,
  old_funnel_stage text, new_funnel_stage text
);
alter table post_classification_log enable row level security;
drop policy if exists "leer clasificaciones" on post_classification_log;
create policy "leer clasificaciones" on post_classification_log for select using (is_member());

create or replace function public.classify_post(p_post_id text, p_creator_id text, p_funnel_stage text)
returns void language plpgsql security definer set search_path = public as $$
declare o posts%rowtype;
begin
  if not is_member() then raise exception 'No autorizado'; end if;
  select * into o from posts where id = p_post_id for update;
  if not found then raise exception 'Publicación no encontrada'; end if;
  if p_creator_id is not null and not exists (select 1 from creators where id = p_creator_id) then raise exception 'Creador no existe'; end if;
  update posts set creator_id = p_creator_id, funnel_stage = p_funnel_stage where id = p_post_id;
  insert into post_classification_log(post_id, changed_by, old_creator_id, new_creator_id, old_funnel_stage, new_funnel_stage)
  values (p_post_id, auth.uid(), o.creator_id, p_creator_id, o.funnel_stage, p_funnel_stage);
end $$;
revoke all on function public.classify_post(text, text, text) from public;
grant execute on function public.classify_post(text, text, text) to authenticated;

-- =====================================================================
-- Análisis de IA por publicación (opcional). Solo escribe la Edge Function post-analyzer.
-- Insert-only: cada análisis queda guardado con su fecha y modelo.
-- =====================================================================
create table if not exists post_ai_analyses (
  id text primary key default gen_random_uuid()::text,
  post_id text not null references posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  model text not null,
  metrics_captured_at date,
  result jsonb not null,
  requested_by uuid references auth.users(id)
);
create index if not exists post_ai_post_idx on post_ai_analyses(post_id, created_at desc);
alter table post_ai_analyses enable row level security;
drop policy if exists post_ai_read on post_ai_analyses;
create policy post_ai_read on post_ai_analyses for select using (is_member());


-- ---------------------------------------------------------------------
-- v2 (dic 2026): indicadores adicionales. Todos opcionales (null = No disponible).
-- Orgánico vs pagado por publicación; seguidores vs no seguidores y clics de contacto por cuenta.
alter table post_metrics add column if not exists reach_paid bigint;
alter table post_metrics add column if not exists views_paid bigint;
alter table account_snapshots add column if not exists reach_followers bigint;
alter table account_snapshots add column if not exists reach_non_followers bigint;
alter table account_snapshots add column if not exists contact_clicks bigint;

-- Miniaturas de las publicaciones (las URLs de Meta caducan): bucket público de solo lectura.
-- Solo la función de sincronización (service_role) puede escribir.
insert into storage.buckets (id, name, public) values ('thumbs', 'thumbs', true) on conflict (id) do nothing;

-- Proyectos nuevos de Supabase ya no exponen tablas automáticamente: permisos explícitos.
-- La seguridad real la ponen las políticas RLS de arriba (cada tabla tiene RLS activado).
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
alter table social_accounts add column if not exists last_sync_at timestamptz;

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
-- Flujo de aprobación de la planificación.
-- Estados: idea → borrador → en_revision → (cambios ↔ en_revision) → aprobado → publicado.
-- El creador no puede aprobar; si edita una pieza aprobada, vuelve a revisión automáticamente.
alter table content_plan drop constraint if exists content_plan_status_check;
alter table content_plan add constraint content_plan_status_check check (status in ('idea','borrador','en_revision','cambios','aprobado','publicado'));
alter table content_plan add column if not exists topic text;
alter table content_plan add column if not exists review_note text;
alter table content_plan add column if not exists reviewed_by_name text;
alter table content_plan add column if not exists reviewed_at timestamptz;
alter table content_plan add column if not exists submitted_at timestamptz;

-- Bitácora de revisión (solo se agrega): envíos, aprobaciones, pedidos de cambio y comentarios.
create table if not exists plan_events (
  id bigint generated always as identity primary key,
  plan_id uuid not null references content_plan(id) on delete cascade,
  action text not null check (action in ('enviado','aprobado','cambios','comentario','editado')),
  note text,
  at timestamptz not null default now(),
  by_user uuid default auth.uid(),
  by_name text
);
create index if not exists plan_events_plan on plan_events(plan_id, at);
alter table plan_events enable row level security;
create or replace function public.can_see_plan(pid uuid) returns boolean language sql stable security definer set search_path = public as
$$ select public.is_staff() or exists(select 1 from content_plan c where c.id = pid and public.creator_owns_plan(c.creator_id, c.account_id)) $$;
drop policy if exists "leer eventos plan" on plan_events;
create policy "leer eventos plan" on plan_events for select using (can_see_plan(plan_id));
drop policy if exists "registrar eventos plan" on plan_events;
create policy "registrar eventos plan" on plan_events for insert with check (can_see_plan(plan_id) and by_user = auth.uid() and (is_staff() or action in ('enviado','comentario','editado')));
grant select, insert on plan_events to authenticated;
grant all on plan_events to service_role;

create or replace function public.plan_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    if new.status = 'aprobado' and (tg_op = 'INSERT' or old.status is distinct from 'aprobado') then
      raise exception 'Solo el equipo de marketing puede aprobar una pieza.';
    end if;
    if tg_op = 'UPDATE' and old.status in ('aprobado','publicado') and
       (new.title, new.copy, new.script, new.planned_date, new.planned_time, new.account_id, new.format)
       is distinct from (old.title, old.copy, old.script, old.planned_date, old.planned_time, old.account_id, old.format) then
      new.status := 'en_revision'; new.submitted_at := now();
    end if;
    if tg_op = 'UPDATE' then new.review_note := old.review_note; new.reviewed_by_name := old.reviewed_by_name; new.reviewed_at := old.reviewed_at; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists content_plan_guard on content_plan;
create trigger content_plan_guard before insert or update on content_plan for each row execute function public.plan_guard();

-- Inventario de calendarios: quién hizo el último cambio
alter table content_plan add column if not exists updated_by_name text;
update content_plan set updated_by_name = created_by_name where updated_by_name is null;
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
