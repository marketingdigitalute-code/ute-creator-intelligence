-- Música en los reels de Instagram que ARTI publica solo.
-- Requiere auto-publish.sql ya ejecutado y la función auto-publish actualizada. Si se vuelve a ejecutar auto-publish.sql, ejecute este archivo después.
-- Solo AGREGA dos columnas vacías. Se puede ejecutar más de una vez. No publica nada.
alter table content_plan add column if not exists audio jsonb;  -- {id,title,artist,ms,mode}: canción elegida; mode = 'principal' | 'fondo'
alter table publish_jobs add column if not exists audio jsonb;  -- copia de lo autorizado

-- Al programar, la autorización guarda la canción de la pieza (solo reels de Instagram: Meta no lo permite en lo demás).
create or replace function public.publish_job_audio() returns trigger language plpgsql security definer set search_path = public as $$
declare a jsonb;
begin
  new.audio := null;
  if new.platform = 'instagram' and new.format in ('reel','video') then
    select audio into a from content_plan where id = new.plan_id;
    if a is not null and jsonb_typeof(a) = 'object' then
      if coalesce(a->>'id', '') !~ '^[0-9]{1,40}$' then raise exception 'La canción elegida no es válida. Elíjala otra vez.'; end if;
      new.audio := a;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists publish_jobs_audio on publish_jobs;
create trigger publish_jobs_audio before insert on publish_jobs for each row execute function public.publish_job_audio();
revoke all on function public.publish_job_audio() from public, anon, authenticated;

-- Cambiar la canción también detiene lo programado, igual que cambiar el texto o la hora.
create or replace function public.plan_change_cancels_publish() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.copy, new.media, new.account_id, new.format, new.planned_date, new.planned_time, new.audio) is not distinct from (old.copy, old.media, old.account_id, old.format, old.planned_date, old.planned_time, old.audio)
     and (new.status = old.status or new.status = 'aprobado') then return new; end if;
  update publish_jobs set status = 'cancelado', updated_at = now(),
    last_error = case when tg_op = 'DELETE' then 'La pieza se eliminó' else 'La pieza cambió después de autorizarla' end
    where plan_id = old.id and status = 'programado';
  return case when tg_op = 'DELETE' then old else new end;
end $$;

notify pgrst, 'reload schema';
select 'Música en reels instalada' as listo, (select count(*) from publish_jobs where status = 'programado') as en_cola;
