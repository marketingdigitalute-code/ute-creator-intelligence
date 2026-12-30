// =====================================================================
// tiktok-sync · Métricas orgánicas de TikTok (Display API o Accounts API, según cómo autorizó cada cuenta)
// Trae de cada cuenta autorizada: sus publicaciones con métricas, los seguidores por día
// (hasta 60 días atrás en la primera corrida) y la audiencia. Solo lee: no publica nada.
// Las publicaciones entran sin creador y se asignan en "Etiquetar publicaciones".
// Lo que TikTok no entregue queda como null ("No disponible"), nunca como cero.
//
// Por la vía Display no hay alcance, tiempo de visualización, audiencia ni seguidores de días pasados.
// Secretos: CRON_SECRET y las claves de la app (ver tiktok-auth). Opcional: TIKTOK_LOOKBACK_DAYS (365).
// El token de cada cuenta lo guarda tiktok-auth y aquí se renueva solo.
// =====================================================================
import { admin, authorize, cors, json, ecDate, ecDateTime, startRun, endRun, insertIgnore, upsertToday, persistThumb } from '../_shared/common.ts';
import { API, DISPLAY_VIDEO, credId, display, displayToken, fromDisplay, tt, withFallback, mapDaily, mapAudience, mapPost, mapMetrics, idFromUrl, n, ACCOUNT_BASIC, ACCOUNT_DAILY, ACCOUNT_AUDIENCE, ACCOUNT_EXTRA, VIDEO_BASIC, VIDEO_INSIGHTS, VIDEO_EXTRA } from '../_shared/tiktok.ts';

const BUDGET_MS = 110_000; // las funciones de Supabase tienen tiempo limitado: lo que falte sigue en la próxima corrida
const THUMBS_PER_RUN = 60;

async function getAccess(db: any, openId: string) {
  const { data: cred } = await db.from('integration_credentials').select('*').eq('id', credId(openId)).maybeSingle();
  if (!cred) throw new Error('esta cuenta todavía no autorizó la app (docs/INTEGRACIONES.md).');
  const api = cred.meta?.api === 'display' ? 'display' : 'business';
  if (cred.expires_at && new Date(cred.expires_at).getTime() - Date.now() > 10 * 60 * 1000) return { token: cred.access_token, api };
  const save = async (d: any) => {
    const { error } = await db.from('integration_credentials').update({ access_token: d.access_token, refresh_token: d.refresh_token || cred.refresh_token,
      expires_at: new Date(Date.now() + (d.expires_in || 86400) * 1000).toISOString(), updated_at: new Date().toISOString() }).eq('id', cred.id);
    if (error) throw new Error(`no se pudo guardar el permiso renovado: ${error.message}`);
    return { token: d.access_token, api };
  };
  if (api === 'display') {
    let d; try { d = await displayToken({ client_key: Deno.env.get('TIKTOK_CLIENT_KEY') || '', client_secret: Deno.env.get('TIKTOK_CLIENT_SECRET') || '', grant_type: 'refresh_token', refresh_token: cred.refresh_token }); }
    catch (e) { throw new Error(`no se pudo renovar el permiso (${(e as Error).message}). Vuelva a autorizar la cuenta.`); }
    return save(d);
  }
  const r = await fetch(`${API}/tt_user/oauth2/refresh_token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('TIKTOK_APP_ID'), client_secret: Deno.env.get('TIKTOK_APP_SECRET'), grant_type: 'refresh_token', refresh_token: cred.refresh_token }) });
  const b = await r.json();
  if (b.code !== 0) throw new Error(`no se pudo renovar el permiso (${b.message}). Vuelva a autorizar la cuenta.`);
  return save(b.data);
}

async function syncAccount(db: any, acc: any, today: string, log: any, late: () => boolean) {
  const { token, api } = await getAccess(db, acc.external_id);
  const drop = (what: string) => (missing: string[], why: string) => log.warnings.push(`${acc.handle}: sin ${missing.join(', ')} en ${what} (${why}).`);

  if (api === 'display') await syncFollowers(db, acc, token, today); else await syncProfile(db, acc, token, today, log, drop);

  // Publicaciones, de la más reciente a la más antigua, en páginas de 20
  const from = ecDate(-Number(Deno.env.get('TIKTOK_LOOKBACK_DAYS') || 365));
  let sets = [[...VIDEO_BASIC, ...VIDEO_INSIGHTS, ...VIDEO_EXTRA], [...VIDEO_BASIC, ...VIDEO_INSIGHTS], VIDEO_BASIC];
  const page = async (cursor?: number) => {
    const at = { max_count: 20, ...(cursor ? { cursor } : {}) };
    if (api === 'display') { const d = await display('video/list/', token, DISPLAY_VIDEO, at); return { ...d, videos: (d.videos || []).map(fromDisplay) }; }
    const res = await withFallback(sets, (fields) => tt('business/video/list/', token, { business_id: acc.external_id, fields, ...at }), drop('las publicaciones'));
    sets = sets.slice(sets.indexOf(res.fields)); // no repetir en cada página los campos ya rechazados
    return res.data as any;
  };
  let cursor: number | undefined, more = true;
  // Publicaciones ya cargadas por archivo: se reconocen por su enlace para no contarlas dos veces.
  const { data: old, error: eOld } = await db.from('posts').select('id,url').eq('account_id', acc.id).eq('source', 'import').limit(1000);
  if (eOld) throw new Error(`posts: ${eOld.message}`);
  const imported = new Map((old || []).map((p: any) => [idFromUrl(p.url), p.id]).filter(([k]: any) => k));
  while (more) {
    if (late()) { log.partial = true; log.warnings.push(`${acc.handle}: faltaron publicaciones antiguas por tiempo.`); break; }
    const data: any = await page(cursor);
    const vids = (data.videos || []).map((v: any) => ({ v, when: ecDateTime(Number(v.create_time)) }));
    const keep = vids.filter((x: any) => x.when.date >= from);
    if (keep.length) {
      await insertIgnore(db, 'posts', keep.filter((x: any) => !imported.has(String(x.v.item_id))).map((x: any) => mapPost(acc, x.v, x.when)), 'dedupe_key');
      // La publicación puede existir con otro id (importada antes): se busca por dedupe_key
      const { data: rows, error } = await db.from('posts').select('id,dedupe_key').in('dedupe_key', keep.map((x: any) => `tiktok|${x.v.item_id}`));
      if (error) throw new Error(`posts: ${error.message}`);
      const ids = new Map((rows || []).map((p: any) => [p.dedupe_key, p.id]));
      const idOf = (v: any) => (imported.get(String(v.item_id)) || ids.get(`tiktok|${v.item_id}`)) as string;
      await upsertToday(db, 'post_metrics', keep.filter((x: any) => idOf(x.v)).map((x: any) => mapMetrics(idOf(x.v), today, x.v)), 'post_id,captured_at,source');
      for (const { v } of keep) { if (log.thumbs >= THUMBS_PER_RUN || late()) break; if (await persistThumb(db, `tiktok|${v.item_id}`, v.thumbnail_url)) log.thumbs++; }
      log.posts += keep.length;
    }
    const next = data.cursor;
    more = !!data.has_more && !!next && next !== cursor && !(vids.length && !keep.length); cursor = next;
  }
}

/** Vía Display: solo el total de seguidores de hoy. El historial se arma con las corridas diarias. */
async function syncFollowers(db: any, acc: any, token: string, today: string) {
  const { user } = await display('user/info/', token, ['open_id', 'follower_count']);
  const followers = n(user?.follower_count); if (followers === null) return;
  await insertIgnore(db, 'account_snapshots', [{ account_id: acc.id, date: today, followers, gained: null, lost: null, profile_visits: null, website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }], 'account_id,date,source');
}

/** Vía Business: seguidores por día (hasta 60 días atrás) y audiencia. */
async function syncProfile(db: any, acc: any, token: string, today: string, log: any, drop: (what: string) => (missing: string[], why: string) => void) {
  const core = [...ACCOUNT_BASIC, ...ACCOUNT_DAILY];
  const { data: info } = await withFallback([[...core, ...ACCOUNT_AUDIENCE, ...ACCOUNT_EXTRA], [...core, ...ACCOUNT_AUDIENCE], core, ACCOUNT_BASIC],
    (fields) => tt('business/get/', token, { business_id: acc.external_id, start_date: ecDate(-59), end_date: ecDate(-1), fields }), drop('la cuenta'));
  const daily = mapDaily(acc.id, info);
  await insertIgnore(db, 'account_snapshots', daily, 'account_id,date,source');
  if (!daily.length) log.warnings.push(`${acc.handle}: TikTok todavía no entrega seguidores por día (tarda 24 a 48 horas).`);
  const aud = mapAudience(acc.id, today, info);
  await insertIgnore(db, 'audiences', aud, 'account_id,date,audience_type,dimension,key,source');
  if (!aud.length) log.warnings.push(`${acc.handle}: sin datos de audiencia (TikTok pide al menos 100 seguidores).`);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin(); let runId = '';
  try {
    const who = await authorize(req, db);
    const has = (...ks: string[]) => ks.every((k) => Deno.env.get(k));
    if (!has('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET') && !has('TIKTOK_APP_ID', 'TIKTOK_APP_SECRET')) return json({ error: 'Faltan las claves de la app de TikTok en Supabase. Ver docs/INTEGRACIONES.md' }, 400);
    runId = await startRun(db, 'tiktok-sync');
    const start = Date.now(), late = () => Date.now() - start > BUDGET_MS; const today = ecDate(0);
    const log: any = { by: who, accounts: 0, posts: 0, thumbs: 0, warnings: [] as string[], errors: [] as string[] };
    const { data: accounts, error } = await db.from('social_accounts').select('*').eq('api_enabled', true).eq('platform', 'tiktok').not('external_id', 'is', null).order('last_sync_at', { ascending: true, nullsFirst: true });
    if (error) throw new Error(`social_accounts: ${error.message}`);
    if (!accounts?.length) log.errors.push('Ninguna cuenta de TikTok autorizada todavía.');
    for (const acc of accounts || []) {
      if (late()) { log.pending = (log.pending || 0) + 1; continue; }
      try { await db.from('social_accounts').update({ last_sync_at: new Date().toISOString() }).eq('id', acc.id); await syncAccount(db, acc, today, log, late); log.accounts++; }
      catch (e) { log.errors.push(`${acc.handle}: ${(e as Error).message}`); }
    }
    await db.from('imports').insert({ dataset: 'api_tiktok', source_id: 'tiktok_business', source: 'api', user_name: who, period_to: today, status: log.errors.length ? 'con_advertencias' : 'validado', rows_ok: log.posts, notes: [...log.errors, ...log.warnings].slice(0, 20).join(' | ') || null });
    await endRun(db, runId, log.errors.length ? (log.accounts ? 'parcial' : 'error') : 'ok', log);
    return json(log);
  } catch (e) {
    if (e instanceof Response) return e;
    if (runId) await endRun(db, runId, 'error', { error: (e as Error).message });
    return json({ error: (e as Error).message }, 500);
  }
});
