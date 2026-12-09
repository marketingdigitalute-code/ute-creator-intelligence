-- Puesta en marcha UTE: unidades, cuentas con API y programación automática.
-- Idempotente: se puede ejecutar más de una vez.
insert into units(id,name,type,color,source) values
 ('u_ute','Universidad UTE (institucional)','institucional','#0b3d91','manual'),
 ('u_cuenca','Sede Cuenca','otra','#1f77b4','manual'),
 ('u_manabi','Sede Manabí','otra','#ff7f0e','manual'),
 ('u_sto','Sede Santo Domingo','otra','#2ca02c','manual'),
 ('u_ing','Facultad de Ciencias de la Ingeniería e Industrias','facultad','#d62728','manual'),
 ('u_vet','Facultad de Ciencias Veterinarias y Agronomía','facultad','#9467bd','manual'),
 ('u_fcsee','Facultad de Ciencias de la Salud (FCSEE)','facultad','#8c564b','manual'),
 ('u_gastro','Escuela de Gastronomía','facultad','#e377c2','manual'),
 ('u_fdcas','Facultad FDCAS','facultad','#7f7f7f','manual')
on conflict (id) do nothing;

insert into social_accounts(id,platform,handle,owner_type,unit_id,external_id,api_enabled,source) values
 ('ig_ute_oficial','instagram','ute_oficial','institucional','u_ute','17841407676020384',true,'api'),
 ('fb_ute_oficial','facebook','Universidad UTE','institucional','u_ute','133389083363708',true,'api'),
 ('ig_ute_campuscuenca','instagram','ute_campuscuenca','institucional','u_cuenca','17841475620955628',true,'api'),
 ('fb_ute_cuenca','facebook','UTE Campus Cuenca','institucional','u_cuenca','665826869954813',true,'api'),
 ('ig_ute_manabi','instagram','ute_manabi','institucional','u_manabi','17841465230954888',true,'api'),
 ('fb_ute_manabi','facebook','UTE Manabí','institucional','u_manabi','245291591999980',true,'api'),
 ('ig_ute_santodomingo','instagram','ute_santodomingo','institucional','u_sto','17841467187604897',true,'api'),
 ('fb_ute_santodomingo','facebook','UTE Santo Domingo','institucional','u_sto','169923903067573',true,'api'),
 ('ig_ute_ingenierias','instagram','ute_ingenierias','institucional','u_ing','17841434317948545',true,'api'),
 ('fb_ute_ingenierias','facebook','Facultad de Ciencias de la Ingeniería e Industrias','institucional','u_ing','1196185033568301',true,'api'),
 ('ig_ute_veterinaria','instagram','ute_veterinariagronomia','institucional','u_vet','17841472391874610',true,'api'),
 ('fb_ute_veterinaria','facebook','UTE Veterinaria y Agronomía','institucional','u_vet','568841509643995',true,'api'),
 ('ig_ute_fcsee','instagram','ute_fcsee','institucional','u_fcsee','17841464590844516',true,'api'),
 ('fb_ute_fcsee','facebook','UTE FCSEE','institucional','u_fcsee','342326625629215',true,'api'),
 ('ig_ute_gastronomia','instagram','ute_gastronomia','institucional','u_gastro','17841466287482552',true,'api'),
 ('fb_ute_gastronomia','facebook','UTE Gastronomía','institucional','u_gastro','332132193306604',true,'api'),
 ('fb_ute_fdcas','facebook','UTE FDCAS','institucional','u_fdcas','413382635202941',true,'api')
on conflict (id) do nothing;

-- Programación: el secreto del cron se genera DENTRO de la base (Vault); nadie lo escribe ni lo ve.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select vault.create_secret(encode(extensions.gen_random_bytes(24),'hex'),'cron_secret')
 where not exists (select 1 from vault.secrets where name='cron_secret');
create or replace function public.check_cron_secret(s text) returns boolean
 language sql security definer set search_path = '' as
 $$ select exists(select 1 from vault.decrypted_secrets where name='cron_secret' and decrypted_secret = s) $$;
revoke all on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;

select cron.unschedule(jobname) from cron.job where jobname in ('ute-meta-sync','ute-meta-stories');
select cron.schedule('ute-meta-sync', '0 */3 * * *', $c$
  select net.http_post(url := 'https://lztpmzdzvumkxqtzxynx.supabase.co/functions/v1/meta-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='cron_secret')),
    body := '{"mode":"cron"}'::jsonb, timeout_milliseconds := 300000);
$c$);
select cron.schedule('ute-meta-stories', '30 */4 * * *', $c$
  select net.http_post(url := 'https://lztpmzdzvumkxqtzxynx.supabase.co/functions/v1/meta-sync',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='cron_secret')),
    body := '{"mode":"cron","only":"stories"}'::jsonb, timeout_milliseconds := 300000);
$c$);
select 'UTE: '||(select count(*) from social_accounts where api_enabled)||' cuentas, '||(select count(*) from cron.job where jobname like 'ute-%')||' tareas programadas' as listo;
