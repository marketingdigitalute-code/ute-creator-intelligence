-- Aviso al celular: a la hora de la pieza, ARTI avisa a quien la publica a mano (para poner música de Instagram o Facebook).
-- Requiere auto-publish.sql y creators-publish.sql ya ejecutados. Solo AGREGA. Se puede ejecutar más de una vez.
-- No publica nada: solo manda una notificación a los celulares que la persona activó.

-- Celulares activados. La dirección la entrega el navegador; solo se aceptan los servicios oficiales de notificaciones.
create table if not exists push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subs_user on push_subs(user_id);

-- Piezas con aviso. Sigue la fecha y la hora de la pieza: si se mueve, el aviso se mueve con ella.
create table if not exists plan_reminders (
  plan_id uuid primary key references content_plan(id) on delete cascade,
  created_by uuid not null references profiles(id) on delete cascade,
  created_by_name text,
  created_at timestamptz not null default now(),
  sent_key text,          -- fecha y hora de la pieza cuando se avisó
  sent_at timestamptz,
  devices int,            -- a cuántos celulares llegó
  last_error text
);

-- Par de claves del servidor (lo crea la función la primera vez). Solo lo lee el servidor.
create table if not exists push_keys (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_jwk jsonb not null,
  created_at timestamptz not null default now()
);

alter table push_subs enable row level security;
alter table plan_reminders enable row level security;
alter table push_keys enable row level security;
drop policy if exists "leer mis celulares" on push_subs;
create policy "leer mis celulares" on push_subs for select to authenticated using (user_id = auth.uid());
drop policy if exists "leer avisos" on plan_reminders;
create policy "leer avisos" on plan_reminders for select to authenticated using (is_staff() or can_see_plan(plan_id));
revoke all on push_subs, plan_reminders, push_keys from anon, authenticated;
grant select on plan_reminders to authenticated;
grant select (id, user_id, endpoint, device, created_at, last_ok_at) on push_subs to authenticated;
grant all on push_subs, plan_reminders, push_keys to service_role;

create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then raise exception 'Inicie sesión para activar los avisos.'; end if;
  if p_endpoint !~ '^https://(fcm\.googleapis\.com|[a-z0-9-]+\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/' or length(p_endpoint) > 1000
     or p_p256dh !~ '^[A-Za-z0-9_-]{87}$' or p_auth !~ '^[A-Za-z0-9_-]{22}$' then raise exception 'Este navegador no es compatible con los avisos.'; end if;
  insert into push_subs(user_id, endpoint, p256dh, auth, device) values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 60))
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device;
  delete from push_subs where user_id = auth.uid() and id not in (select id from push_subs where user_id = auth.uid() order by created_at desc limit 10);
end $$;
create or replace function public.drop_push_sub(p_endpoint text) returns void language sql security definer set search_path = public as
$$ delete from push_subs where endpoint = p_endpoint and user_id = auth.uid() $$;

-- Enciende o apaga el aviso de una pieza. Una pieza sale sola o con aviso, nunca las dos: así no se publica dos veces.
create or replace function public.set_reminder(p_plan uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare c content_plan;
begin
  select * into c from content_plan where id = p_plan for update;
  if not found or not public.can_see_plan(p_plan) then raise exception 'La pieza ya no existe.'; end if;
  if not public.can_publish(c.account_id) then raise exception 'No tiene permiso para programar en esta cuenta. Pídalo al administrador.'; end if;
  if not p_on then delete from plan_reminders where plan_id = p_plan; return; end if;
  if c.status = 'publicado' then raise exception 'Esta pieza ya está publicada.'; end if;
  if c.planned_time is null then raise exception 'Falta la hora de publicación.'; end if;
  if (c.planned_date::text || ' ' || c.planned_time)::timestamp at time zone 'America/Guayaquil' < now() then raise exception 'Esa hora ya pasó. Elija una desde 5 minutos en adelante.'; end if;
  if jsonb_array_length(c.media) = 0 then raise exception 'Falta subir el arte o el video.'; end if;
  update publish_jobs set status = 'cancelado', last_error = 'Se cambió a aviso al celular', updated_at = now() where plan_id = p_plan and status = 'programado';
  if exists (select 1 from publish_jobs where plan_id = p_plan and status in ('publicando','publicado','revisar')) then raise exception 'Esta pieza ya salió o está saliendo.'; end if;
  insert into plan_reminders(plan_id, created_by, created_by_name) values (p_plan, auth.uid(), (select full_name from profiles where id = auth.uid()))
    on conflict (plan_id) do update set created_by = excluded.created_by, created_by_name = excluded.created_by_name, sent_key = null, sent_at = null, devices = null, last_error = null;
end $$;
create or replace function public.publish_job_drops_reminder() returns trigger language plpgsql security definer set search_path = public as $$
begin delete from plan_reminders where plan_id = new.plan_id; return new; end $$;
drop trigger if exists publish_jobs_drop_reminder on publish_jobs;
create trigger publish_jobs_drop_reminder after insert on publish_jobs for each row when (new.plan_id is not null) execute function public.publish_job_drops_reminder();

-- Avisos que ya tocan. Si el programador estuvo caído más de 30 minutos no avisa tarde: queda anotado.
create or replace view public.reminders_due with (security_invoker = true) as
  select r.plan_id, c.planned_date::text || ' ' || c.planned_time as key, (c.planned_date::text || ' ' || c.planned_time)::timestamp at time zone 'America/Guayaquil' as at
  from plan_reminders r join content_plan c on c.id = r.plan_id
  where c.planned_time is not null and c.status <> 'publicado' and r.sent_key is distinct from c.planned_date::text || ' ' || c.planned_time
    and (c.planned_date::text || ' ' || c.planned_time)::timestamp at time zone 'America/Guayaquil' <= now();
revoke all on reminders_due from anon, authenticated;
grant select on reminders_due to service_role;

-- Toma los avisos que tocan (una sola vez) y devuelve a qué celulares van: los de quien lo encendió y los del creador de la pieza.
create or replace function public.claim_reminders() returns table (plan_id uuid, multi_id uuid, title text, format text, platform text, handle text, sub_id uuid, endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare ids uuid[];
begin
  with u as (
    update plan_reminders r set sent_key = d.key, sent_at = case when d.at >= now() - interval '30 minutes' then now() end, devices = 0,
      last_error = case when d.at < now() - interval '30 minutes' then 'El aviso no salió a su hora.' else 'Ningún celular tiene los avisos activados.' end
    from reminders_due d where d.plan_id = r.plan_id and r.sent_key is distinct from d.key returning r.plan_id as pid, r.sent_at as at2)
  select coalesce(array_agg(u.pid) filter (where u.at2 is not null), '{}') into ids from u;
  return query select c.id, c.multi_id, c.title, c.format, c.platform, a.handle, s.id, s.endpoint, s.p256dh, s.auth
    from plan_reminders r join content_plan c on c.id = r.plan_id left join social_accounts a on a.id = c.account_id
    join profiles p on p.id = r.created_by or (p.role::text = 'creador' and p.creator_id = c.creator_id)
    join push_subs s on s.user_id = p.id where r.plan_id = any(ids);
end $$;

create or replace function public.reminder_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from reminders_due) then return; end if;
  perform net.http_post(url := 'https://lztpmzdzvumkxqtzxynx.supabase.co/functions/v1/push-notify',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"mode":"cron"}'::jsonb, timeout_milliseconds := 60000);
end $$;

revoke all on function public.save_push_sub(text,text,text,text), public.drop_push_sub(text), public.set_reminder(uuid,boolean), public.claim_reminders(), public.reminder_tick(), public.publish_job_drops_reminder() from public, anon, authenticated;
grant execute on function public.save_push_sub(text,text,text,text), public.drop_push_sub(text), public.set_reminder(uuid,boolean) to authenticated;
grant execute on function public.claim_reminders() to service_role;

select cron.unschedule(jobname) from cron.job where jobname = 'ute-avisos';
select cron.schedule('ute-avisos', '* * * * *', 'select public.reminder_tick()');
notify pgrst, 'reload schema';
select 'Avisos al celular instalados' as listo, (select count(*) from push_subs) as celulares, (select count(*) from plan_reminders) as piezas_con_aviso;
