-- Flujo de aprobación de la planificación.
-- Estados: idea → borrador → en_revision → (cambios ↔ en_revision) → aprobado → publicado.
-- El creador no puede aprobar; si edita una pieza aprobada, vuelve a revisión automáticamente.
alter table content_plan drop constraint if exists content_plan_status_check;
alter table content_plan add constraint content_plan_status_check check (status in ('idea','borrador','en_revision','cambios','aprobado','publicado'));
-- Categoría temática de la pieza (pilar de contenido), además del formato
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

-- Aprobación presencial (dic 2026): varios calendarios por mes y sin devolver a revisión al editar.
alter table content_plan add column if not exists calendar text not null default '';
create or replace function public.plan_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    if new.status = 'aprobado' and (tg_op = 'INSERT' or old.status is distinct from 'aprobado') then
      raise exception 'Solo el equipo de marketing puede aprobar una pieza.';
    end if;
    if tg_op = 'UPDATE' then new.review_note := old.review_note; new.reviewed_by_name := old.reviewed_by_name; new.reviewed_at := old.reviewed_at; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
