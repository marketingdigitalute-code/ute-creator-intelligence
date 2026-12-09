-- Programación diaria de los conectores (ejecutar DESPUÉS de desplegar las funciones).
-- Requiere las extensiones pg_cron y pg_net (Supabase > Database > Extensions).
-- Reemplace <PROJECT_REF> y <CRON_SECRET> (el mismo valor guardado como secreto CRON_SECRET).
-- meta-sync cada 3 horas (para revisar el día a cualquier hora). Las cifras del día se actualizan en cada corrida; los días anteriores no se tocan.
select cron.schedule('ute-meta-sync', '0 */3 * * *', $$
  select net.http_post(url := 'https://<PROJECT_REF>.supabase.co/functions/v1/meta-sync',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb, body := '{"mode":"cron"}'::jsonb);
$$);
select cron.schedule('ute-tiktok-sync', '15 11 * * *', $$
  select net.http_post(url := 'https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-sync',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb, body := '{"mode":"cron"}'::jsonb);
$$);
-- Historias de Instagram: la API solo muestra las activas (24 h). Captura cada 4 horas.
select cron.schedule('ute-meta-stories', '30 */4 * * *', $$
  select net.http_post(url := 'https://<PROJECT_REF>.supabase.co/functions/v1/meta-sync',
    headers := '{"Content-Type":"application/json","x-cron-secret":"<CRON_SECRET>"}'::jsonb, body := '{"mode":"cron","only":"stories"}'::jsonb);
$$);
-- Para ver ejecuciones: select * from cron.job_run_details order by start_time desc limit 20;
