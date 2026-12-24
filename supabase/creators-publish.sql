-- "Automatizado" para los creadores: cada uno programa sus piezas sin revisión previa, solo en las cuentas que tiene asignadas.
-- Requiere auto-publish.sql ya ejecutado. Si se vuelve a ejecutar auto-publish.sql, ejecute este archivo después.
-- Se puede ejecutar más de una vez. No publica nada por sí solo.
--
-- Reglas que impone la base:
--   1. Programa el administrador, o un usuario con el permiso "can_publish" (se cambia en Configuración > Usuarios).
--   2. Un creador solo en cuentas asignadas a él (creator_accounts), aunque manipule la app.
--   3. Nunca en el pasado: la pantalla pide 10 minutos de margen y la base exige al menos 4.
--   4. "Detener todo" sigue siendo del administrador y frena a todos.

-- Los usuarios que ya existen quedan con el permiso; los que se creen después empiezan sin él.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'can_publish') then
    alter table profiles add column can_publish boolean not null default true;
    alter table profiles alter column can_publish set default false;
    update publish_settings set enabled = true, updated_at = now(), updated_by_name = 'Instalación' where id = 1; -- cada pieza sigue apagada hasta que alguien la automatiza
  end if;
end $$;

create or replace function public.can_publish(p_account text) returns boolean language sql stable security definer set search_path = public as
$$ select public.is_admin() or exists(select 1 from profiles p where p.id = auth.uid() and p.can_publish and (p.role::text = 'analista' or (p.role::text = 'creador' and p_account in (select public.my_accounts())))) $$;

-- El creador sigue sin poder aprobar a mano. Solo authorize_publish marca la pieza como aprobada, y solo dentro de su propia operación.
create or replace function public.plan_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    if new.status = 'aprobado' and (tg_op = 'INSERT' or old.status is distinct from 'aprobado')
       and not (tg_op = 'UPDATE' and coalesce(current_setting('arti.authorizing', true), '') = new.id::text) then
      raise exception 'Solo el equipo de marketing puede aprobar una pieza.';
    end if;
    if tg_op = 'UPDATE' then new.review_note := old.review_note; new.reviewed_by_name := old.reviewed_by_name; new.reviewed_at := old.reviewed_at; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.authorize_publish(p_plan uuid, p_caption text, p_media jsonb, p_key text, p_now boolean default false)
returns publish_jobs language plpgsql security definer set search_path = public as $$
declare c content_plan; a social_accounts; j publish_jobs; k text; ts timestamptz; n int; vids int;
begin
  select * into c from content_plan where id = p_plan for update;
  if not found or not public.can_see_plan(p_plan) then raise exception 'La pieza ya no existe.'; end if;
  if not public.can_publish(c.account_id) then raise exception 'No tiene permiso para automatizar en esta cuenta. Pídalo al administrador.'; end if;
  if not (select enabled from publish_settings where id = 1) then raise exception 'El administrador detuvo la automatización.'; end if;
  if c.status = 'publicado' then raise exception 'Esta pieza ya está publicada.'; end if;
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
  if p_now then
    if not public.is_admin() then raise exception 'Solo un administrador puede publicar de inmediato.'; end if;
    ts := now();
  else
    if c.planned_time is null then raise exception 'Falta la hora de publicación.'; end if;
    ts := (c.planned_date::text || ' ' || c.planned_time)::timestamp at time zone 'America/Guayaquil';
    if ts < now() + interval '4 minutes' then raise exception 'Elija una hora desde 10 minutos en adelante.'; end if;
  end if;
  if c.status <> 'aprobado' then
    perform set_config('arti.authorizing', c.id::text, true);
    update content_plan set status = 'aprobado' where id = c.id;
    perform set_config('arti.authorizing', '', true);
  end if;
  begin
    insert into publish_jobs(plan_id, account_id, platform, format, caption, media, planned_key, scheduled_at, approved_by, approved_by_name)
    values (c.id, a.id, a.platform::text, c.format, coalesce(c.copy, ''), c.media, k, ts, auth.uid(), (select full_name from profiles where id = auth.uid())) returning * into j;
  exception when unique_violation then raise exception 'Esta pieza ya está programada o publicada.'; end;
  return j;
end $$;

create or replace function public.cancel_publish(p_job uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from publish_jobs j where j.id = p_job and public.can_publish(j.account_id) and (public.is_admin() or public.can_see_plan(j.plan_id))) then
    raise exception 'No tiene permiso para cancelar esta publicación.'; end if;
  update publish_jobs set status = 'cancelado', last_error = 'Cancelada por ' || coalesce((select full_name from profiles where id = auth.uid()), 'un usuario'), updated_at = now() where id = p_job and status = 'programado';
  if not found then raise exception 'Ya no se puede cancelar: empezó a publicarse o ya terminó.'; end if;
end $$;

revoke all on function public.can_publish(text), public.authorize_publish(uuid,text,jsonb,text,boolean), public.cancel_publish(uuid) from public, anon;
grant execute on function public.can_publish(text), public.authorize_publish(uuid,text,jsonb,text,boolean), public.cancel_publish(uuid) to authenticated;

notify pgrst, 'reload schema';
select (select count(*) from profiles where can_publish) as pueden_automatizar, (select count(*) from profiles p where p.role::text = 'creador' and exists (select 1 from creator_accounts ca where ca.creator_id = p.creator_id)) as creadores_con_cuentas,
  (select enabled from publish_settings) as activa, (select count(*) from publish_jobs where status = 'programado') as en_cola;
