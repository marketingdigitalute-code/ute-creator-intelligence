-- Publicación automática en Instagram y Facebook.
-- Requiere: schema.sql, creators-access.sql, content-plan.sql, plan-review.sql y plan-multicuenta.sql ya ejecutados.
-- Solo AGREGA (una columna, dos tablas y un espacio privado de archivos). Se puede ejecutar más de una vez.
-- Queda APAGADA: nada se publica hasta que un administrador la encienda en Configuración > Integraciones API.
--
-- Después de este archivo ejecute siempre creators-publish.sql: reemplaza las reglas 1 y de cancelación para incluir a los creadores.
--
-- Reglas que impone la base, no la pantalla:
--   1. Solo un administrador (master) autoriza, y solo piezas en estado "aprobado".
--   2. Se autoriza una copia exacta (texto, archivos, cuenta y hora). Si la pieza cambia después, la autorización se anula.
--   3. Una pieza no puede tener dos publicaciones vivas a la vez: así no sale repetida.

alter table content_plan add column if not exists media jsonb not null default '[]'::jsonb; -- [{path,type,name,size,w,h,dur}]

create table if not exists publish_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by_name text
);
insert into publish_settings(id) values (1) on conflict do nothing;

-- Estados: programado → publicando → publicado | error | revisar (no se sabe si salió) ; cancelado
create table if not exists publish_jobs (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid references content_plan(id) on delete set null,
  account_id text not null references social_accounts(id),
  platform text not null check (platform in ('instagram','facebook')),
  format text not null,
  caption text not null default '',
  media jsonb not null,
  planned_key text not null,               -- fecha y hora de la pieza al autorizar ('2027-01-15 18:00')
  scheduled_at timestamptz not null,
  status text not null default 'programado' check (status in ('programado','publicando','publicado','error','revisar','cancelado')),
  approved_by uuid not null,
  approved_by_name text,
  approved_at timestamptz not null default now(),
  step jsonb not null default '{}'::jsonb, -- avance en Meta (contenedores, id del video)
  tries int not null default 0,
  next_try_at timestamptz,
  last_error text,
  external_id text,
  permalink text,
  published_at timestamptz,
  media_cleaned_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index if not exists publish_jobs_one_live on publish_jobs(plan_id) where status in ('programado','publicando','publicado','revisar');
create index if not exists publish_jobs_due on publish_jobs(status, scheduled_at);

alter table publish_settings enable row level security;
alter table publish_jobs enable row level security;
drop policy if exists "leer publish_settings" on publish_settings;
create policy "leer publish_settings" on publish_settings for select to authenticated using (true);
drop policy if exists "leer publish_jobs" on publish_jobs;
create policy "leer publish_jobs" on publish_jobs for select to authenticated using (is_staff() or can_see_plan(plan_id));
-- Nadie escribe directo: solo por las funciones de abajo.
revoke all on publish_jobs, publish_settings from anon, authenticated;
grant select on publish_jobs, publish_settings to authenticated;
grant all on publish_jobs, publish_settings to service_role;

create or replace function public.set_publishing(p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede encender o apagar la publicación automática.'; end if;
  update publish_settings set enabled = p_on, updated_at = now(), updated_by_name = (select full_name from profiles where id = auth.uid()) where id = 1;
end $$;

-- Autoriza una pieza. p_caption, p_media y p_key son lo que el administrador tenía en pantalla: si ya no coincide, no se autoriza.
create or replace function public.authorize_publish(p_plan uuid, p_caption text, p_media jsonb, p_key text, p_now boolean default false)
returns publish_jobs language plpgsql security definer set search_path = public as $$
declare c content_plan; a social_accounts; j publish_jobs; k text; ts timestamptz; n int; vids int;
begin
  if not public.is_admin() then raise exception 'Solo el administrador (master) puede autorizar una publicación.'; end if;
  if not (select enabled from publish_settings where id = 1) then raise exception 'La publicación automática está apagada.'; end if;
  select * into c from content_plan where id = p_plan for update;
  if not found then raise exception 'La pieza ya no existe.'; end if;
  if c.status <> 'aprobado' then raise exception 'La pieza debe estar aprobada antes de programarla.'; end if;
  k := c.planned_date::text || ' ' || coalesce(c.planned_time, '');
  if coalesce(c.copy, '') is distinct from coalesce(p_caption, '') or c.media is distinct from p_media or k is distinct from p_key then
    raise exception 'La pieza cambió mientras la revisaba. Ábrala de nuevo y revise la versión actual.'; end if;
  select * into a from social_accounts where id = c.account_id;
  if not found or a.platform::text not in ('instagram','facebook') then raise exception 'Solo Instagram y Facebook se publican solos.'; end if;
  if not a.api_enabled or a.external_id is null then raise exception 'La cuenta % no está conectada por API.', a.handle; end if;
  if c.format is null or c.format not in ('imagen','carrusel','reel','video','historia') or (c.format = 'historia' and a.platform::text = 'facebook') then
    raise exception 'Este tipo de contenido no se puede publicar solo en esta red.'; end if;
  n := jsonb_array_length(c.media);
  select count(*) into vids from jsonb_array_elements(c.media) m where m->>'type' like 'video/%';
  if n = 0 then raise exception 'Falta subir el arte o el video.'; end if;
  if c.format = 'carrusel' and n not between 2 and 10 then raise exception 'Un carrusel lleva de 2 a 10 archivos.'; end if;
  if c.format <> 'carrusel' and n <> 1 then raise exception 'Este formato lleva un solo archivo.'; end if;
  if c.format in ('reel','video') and vids <> 1 then raise exception 'Este formato necesita un video.'; end if;
  if (c.format = 'imagen' or (c.format = 'carrusel' and a.platform::text = 'facebook')) and vids > 0 then raise exception 'Este formato solo admite imágenes.'; end if;
  if exists (select 1 from jsonb_array_elements(c.media) m where not exists (select 1 from storage.objects o where o.bucket_id = 'plan-media' and o.name = m->>'path')) then
    raise exception 'Uno de los archivos ya no está guardado. Súbalo otra vez.'; end if;
  if a.platform::text = 'instagram' and char_length(coalesce(c.copy, '')) > 2200 then raise exception 'El copy supera los 2200 caracteres de Instagram.'; end if;
  if p_now then ts := now();
  else
    if c.planned_time is null then raise exception 'Falta la hora de publicación.'; end if;
    ts := (c.planned_date::text || ' ' || c.planned_time)::timestamp at time zone 'America/Guayaquil';
    if ts < now() then raise exception 'La fecha y hora ya pasaron.'; end if;
  end if;
  begin
    insert into publish_jobs(plan_id, account_id, platform, format, caption, media, planned_key, scheduled_at, approved_by, approved_by_name)
    values (c.id, a.id, a.platform::text, c.format, coalesce(c.copy, ''), c.media, k, ts, auth.uid(), (select full_name from profiles where id = auth.uid())) returning * into j;
  exception when unique_violation then raise exception 'Esta pieza ya está programada o publicada.'; end;
  return j;
end $$;

create or replace function public.cancel_publish(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede cancelar una publicación.'; end if;
  update publish_jobs set status = 'cancelado', last_error = 'Cancelada por el administrador', updated_at = now() where id = p_job and status = 'programado';
  if not found then raise exception 'Ya no se puede cancelar: empezó a publicarse o ya terminó.'; end if;
end $$;

-- Cuando Meta no confirma si la publicación salió, una persona lo mira en la red y lo resuelve aquí.
create or replace function public.resolve_publish(p_job uuid, p_published boolean) returns void language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_admin() then raise exception 'Solo un administrador puede hacer esto.'; end if;
  update publish_jobs set status = case when p_published then 'publicado' else 'error' end,
    published_at = case when p_published then coalesce(published_at, now()) end,
    last_error = case when p_published then null else 'Se confirmó a mano que no salió' end, updated_at = now()
    where id = p_job and status = 'revisar' returning plan_id into pid;
  if not found then raise exception 'Esta publicación ya no está por revisar.'; end if;
  if p_published then update content_plan set status = 'publicado' where id = pid; end if;
end $$;

-- Si la pieza cambia o se elimina después de autorizada, la autorización se anula.
create or replace function public.plan_change_cancels_publish() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.copy, new.media, new.account_id, new.format, new.planned_date, new.planned_time) is not distinct from (old.copy, old.media, old.account_id, old.format, old.planned_date, old.planned_time)
     and (new.status = old.status or new.status = 'aprobado') then return new; end if;
  update publish_jobs set status = 'cancelado', updated_at = now(),
    last_error = case when tg_op = 'DELETE' then 'La pieza se eliminó' else 'La pieza cambió después de autorizarla' end
    where plan_id = old.id and status = 'programado';
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists content_plan_cancels_publish on content_plan;
create trigger content_plan_cancels_publish before update or delete on content_plan for each row execute function public.plan_change_cancels_publish();

-- La función del servidor toma lo que ya toca. "skip locked" y la espera de 4 minutos evitan que dos corridas tomen lo mismo.
create or replace function public.claim_publish_jobs(p_limit int default 5) returns setof publish_jobs language plpgsql security definer set search_path = public as $$
begin
  if not (select enabled from publish_settings where id = 1) then return; end if;
  -- Si el programador estuvo caído, no se publica tarde sin que nadie lo sepa.
  update publish_jobs set status = 'error', last_error = 'No salió a su hora (más de 30 minutos de retraso). Revise si todavía conviene publicarla.', updated_at = now()
    where status = 'programado' and scheduled_at < now() - interval '30 minutes';
  return query update publish_jobs j set status = 'publicando', next_try_at = now() + interval '4 minutes', updated_at = now()
    where j.id in (select x.id from publish_jobs x where (x.status = 'programado' and x.scheduled_at <= now()) or (x.status = 'publicando' and x.next_try_at <= now())
                   order by x.scheduled_at limit p_limit for update skip locked) returning j.*;
end $$;

revoke all on function public.set_publishing(boolean), public.authorize_publish(uuid,text,jsonb,text,boolean), public.cancel_publish(uuid), public.resolve_publish(uuid,boolean), public.claim_publish_jobs(int) from public, anon, authenticated;
grant execute on function public.set_publishing(boolean), public.authorize_publish(uuid,text,jsonb,text,boolean), public.cancel_publish(uuid), public.resolve_publish(uuid,boolean) to authenticated;
grant execute on function public.claim_publish_jobs(int) to service_role;

-- Archivos: espacio PRIVADO. Meta los recibe con un enlace temporal. No hay permiso para reemplazar ni borrar,
-- así un archivo ya autorizado no puede cambiarse por otro con el mismo nombre.
insert into storage.buckets (id, name, public, allowed_mime_types) values ('plan-media', 'plan-media', false, array['image/jpeg','video/mp4','video/quicktime'])
  on conflict (id) do update set public = false, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "subir plan-media" on storage.objects;
create policy "subir plan-media" on storage.objects for insert to authenticated with check (bucket_id = 'plan-media' and (public.is_staff() or public.my_creator() is not null));
-- El creador ve lo que subió y los archivos de las piezas que ya puede ver.
drop policy if exists "leer plan-media" on storage.objects;
create or replace function public.can_see_media(p_name text) returns boolean language sql stable security definer set search_path = public as
$$ select public.is_staff() or exists(select 1 from content_plan c where public.creator_owns_plan(c.creator_id, c.account_id) and c.media @> jsonb_build_array(jsonb_build_object('path', p_name))) $$;
create policy "leer plan-media" on storage.objects for select to authenticated using (bucket_id = 'plan-media' and (owner_id = auth.uid()::text or public.can_see_media(name)));

-- Programador: cada minuto, y solo llama a la función si hay algo que hacer. Usa el mismo secreto interno que meta-sync.
create or replace function public.publish_tick() returns void language plpgsql security definer set search_path = public as $$
begin
  if not (select enabled from publish_settings where id = 1) then return; end if;
  if not exists (select 1 from publish_jobs where (status = 'programado' and scheduled_at <= now()) or (status = 'publicando' and next_try_at <= now())) then return; end if;
  perform net.http_post(url := 'https://lztpmzdzvumkxqtzxynx.supabase.co/functions/v1/auto-publish',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    body := '{"mode":"cron"}'::jsonb, timeout_milliseconds := 150000);
end $$;
revoke all on function public.publish_tick() from public, anon, authenticated;
select cron.unschedule(jobname) from cron.job where jobname = 'ute-auto-publish';
select cron.schedule('ute-auto-publish', '* * * * *', 'select public.publish_tick()');

notify pgrst, 'reload schema';
select 'Publicación automática instalada y ' || case when enabled then 'ENCENDIDA' else 'APAGADA' end as listo from publish_settings;
