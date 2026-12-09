-- Acceso por creador: cada creador solo LEE sus cuentas y sus publicaciones, y solo puede ETIQUETAR (creador, etapa, tema).
-- El filtro lo hace la base (RLS), no la pantalla: aunque alguien manipule la app, la base no le entrega datos ajenos.
-- Requiere: schema.sql y comments.sql ya ejecutados.

alter type role_t add value if not exists 'creador';
alter table profiles add column if not exists creator_id text references creators(id);

-- Qué cuentas maneja cada creador (lo define un administrador).
create table if not exists creator_accounts (
  creator_id text not null references creators(id) on delete cascade,
  account_id text not null references social_accounts(id) on delete cascade,
  primary key (creator_id, account_id)
);
alter table creator_accounts enable row level security;

-- "Equipo" = administrador o analista: ve todo, como hasta ahora.
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from profiles where id = auth.uid() and role::text in ('admin','analista')) $$;
-- is_member pasa a significar "equipo": así todas las políticas existentes dejan fuera a los creadores.
create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public as
$$ select public.is_staff() $$;
create or replace function public.my_creator() returns text language sql stable security definer set search_path = public as
$$ select creator_id from profiles where id = auth.uid() and role::text = 'creador' $$;
create or replace function public.my_accounts() returns setof text language sql stable security definer set search_path = public as
$$ select account_id from creator_accounts where creator_id = public.my_creator() $$;
create or replace function public.creator_sees_post(pid text) returns boolean language sql stable security definer set search_path = public as
$$ select exists(select 1 from posts p where p.id = pid and (p.creator_id = public.my_creator() or p.account_id in (select public.my_accounts()))) $$;

drop policy if exists "leer creator_accounts" on creator_accounts;
create policy "leer creator_accounts" on creator_accounts for select using (is_staff() or creator_id = my_creator());
drop policy if exists "admin escribe creator_accounts" on creator_accounts;
create policy "admin escribe creator_accounts" on creator_accounts for all using (is_admin()) with check (is_admin());
grant select on creator_accounts to authenticated; grant all on creator_accounts to service_role;

-- Lectura del creador (se suma a las políticas del equipo).
drop policy if exists "creador lee cuentas" on social_accounts;
create policy "creador lee cuentas" on social_accounts for select using (id in (select my_accounts()));
drop policy if exists "creador lee publicaciones" on posts;
create policy "creador lee publicaciones" on posts for select using (creator_id = my_creator() or account_id in (select my_accounts()));
drop policy if exists "creador lee metricas" on post_metrics;
create policy "creador lee metricas" on post_metrics for select using (creator_sees_post(post_id));
drop policy if exists "creador lee comentarios" on post_comment_stats;
create policy "creador lee comentarios" on post_comment_stats for select using (creator_sees_post(post_id));
drop policy if exists "creador lee seguidores" on account_snapshots;
create policy "creador lee seguidores" on account_snapshots for select using (account_id in (select my_accounts()));
drop policy if exists "creador lee audiencias" on audiences;
create policy "creador lee audiencias" on audiences for select using (account_id in (select my_accounts()));
drop policy if exists "creador lee unidades" on units;
create policy "creador lee unidades" on units for select using (my_creator() is not null);
drop policy if exists "creador se lee" on creators;
create policy "creador se lee" on creators for select using (id = my_creator());

-- Etiquetar: el creador solo puede marcarse a sí mismo y cambiar etapa / tema / objetivo de publicaciones de sus cuentas.
drop policy if exists "creador etiqueta" on posts;
create policy "creador etiqueta" on posts for update
  using (my_creator() is not null and (creator_id = my_creator() or account_id in (select my_accounts())))
  with check (creator_id is null or creator_id = my_creator());
create or replace function public.creator_label_only() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.my_creator() is not null and not public.is_staff() then
    if (new.id, new.account_id, new.platform, new.published_at, new.title, new.url, new.thumbnail_url, new.format, new.unit_id, new.source, new.dedupe_key)
       is distinct from (old.id, old.account_id, old.platform, old.published_at, old.title, old.url, old.thumbnail_url, old.format, old.unit_id, old.source, old.dedupe_key) then
      raise exception 'Un creador solo puede etiquetar (creador, etapa, tema, objetivo).';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_creator_label_only on posts;
create trigger posts_creator_label_only before update on posts for each row execute function public.creator_label_only();
