// =====================================================================
// tiktok-sync · TikTok API for Business (cuentas Business / organic)
// Captura diaria de seguidores, métricas por video y audiencia (país y género).
// TikTok NO entrega seguidores perdidos ni ciudad/edad de la audiencia por esta
// API: esos campos quedan como null ("No disponible"), nunca como cero.
//
// Secretos requeridos:
//   TIKTOK_APP_ID, TIKTOK_APP_SECRET   App de TikTok for Business Developers
//   CRON_SECRET
// Credenciales de la cuenta (fila 'tiktok_business' en integration_credentials):
//   access_token, refresh_token, expires_at, meta.business_ids = ["<open_id>"]
//   Se cargan una vez con el flujo de autorización (docs/INTEGRACIONES.md) y
//   esta función renueva el access_token automáticamente con el refresh_token.
// Los nombres de campos siguen la documentación v1.3 de TikTok API for Business;
// si TikTok cambia alguno, el campo queda como null y se registra la advertencia.
// =====================================================================
import { admin, authorize, cors, json, ecDate, ecDateTime, num, startRun, endRun, insertIgnore, toPct } from '../_shared/common.ts';

const API = 'https://business-api.tiktok.com/open_api/v1.3';
const VIDEO_FIELDS = ['item_id', 'create_time', 'thumbnail_url', 'share_url', 'caption', 'video_duration', 'video_views', 'reach', 'likes', 'comments', 'shares', 'favorites',
  'total_time_watched', 'average_time_watched', 'full_video_watched_rate', 'profile_views', 'new_followers', 'website_clicks'];
const ACCOUNT_FIELDS = ['username', 'display_name', 'followers_count', 'profile_views', 'audience_countries', 'audience_genders'];

async function tt(path: string, token: string, params: Record<string, unknown>) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(u, { headers: { 'Access-Token': token } });
  const body = await r.json();
  if (body.code !== 0) throw new Error(`TikTok ${path}: ${body.message} (código ${body.code})`);
  return body.data;
}

async function getToken(db: any) {
  const { data: cred } = await db.from('integration_credentials').select('*').eq('id', 'tiktok_business').single();
  if (!cred) throw new Error('No hay credenciales de TikTok. Complete la autorización (docs/INTEGRACIONES.md).');
  if (cred.expires_at && new Date(cred.expires_at).getTime() - Date.now() > 10 * 60 * 1000) return cred;
  // Renovación con refresh_token
  const r = await fetch(`${API}/tt_user/oauth2/refresh_token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('TIKTOK_APP_ID'), client_secret: Deno.env.get('TIKTOK_APP_SECRET'), grant_type: 'refresh_token', refresh_token: cred.refresh_token }) });
  const b = await r.json();
  if (b.code !== 0) throw new Error(`No se pudo renovar el token de TikTok: ${b.message}. Repita la autorización.`);
  const upd = { access_token: b.data.access_token, refresh_token: b.data.refresh_token || cred.refresh_token, expires_at: new Date(Date.now() + (b.data.expires_in || 86400) * 1000).toISOString(), updated_at: new Date().toISOString() };
  await db.from('integration_credentials').update(upd).eq('id', 'tiktok_business');
  return { ...cred, ...upd };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin(); let runId = '';
  try {
    const who = await authorize(req, db);
    runId = await startRun(db, 'tiktok-sync');
    const cred = await getToken(db);
    const today = ecDate(0), yesterday = ecDate(-1), from = ecDate(-7);
    const log = { by: who, accounts: 0, posts: 0, warnings: [] as string[], errors: [] as string[] };
    const { data: accounts } = await db.from('social_accounts').select('*').eq('api_enabled', true).eq('platform', 'tiktok').not('external_id', 'is', null);
    for (const acc of accounts || []) {
      try {
        // Cuenta: seguidores y audiencia
        const info = await tt('business/get/', cred.access_token, { business_id: acc.external_id, start_date: from, end_date: yesterday, fields: ACCOUNT_FIELDS });
        const daily = info.metrics || [];
        const last = daily[daily.length - 1] || {};
        const prev = daily[daily.length - 2] || {};
        const followers = num(last.followers_count ?? info.followers_count);
        await insertIgnore(db, 'account_snapshots', [{ account_id: acc.id, date: yesterday, followers,
          gained: null, lost: null, // TikTok no separa ganados y perdidos: el neto se calcula con la diferencia de seguidores
          profile_visits: num(last.profile_views), website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }], 'account_id,date,source');
        if (num(prev.followers_count) === null && daily.length < 2) log.warnings.push(`TikTok ${acc.handle}: solo hay un día de seguidores; el neto aparecerá desde la próxima captura.`);
        const aud = (arr: any[], dim: string, keyName: string) => toPct((arr || []).map((x: any) => [String(x[keyName] ?? x.country ?? x.gender), Number(x.percentage ?? x.value ?? 0)]))
          .map(([k, v]) => ({ account_id: acc.id, date: today, audience_type: 'seguidores', dimension: dim, key: dim === 'genero' ? ({ Female: 'Mujer', Male: 'Hombre', Other: 'Otro' } as any)[k] || k : k, value_pct: v, source: 'api' }));
        const countries = last.audience_countries || info.audience_countries, genders = last.audience_genders || info.audience_genders;
        if (countries) await insertIgnore(db, 'audiences', aud(countries, 'pais', 'country'), 'account_id,date,audience_type,dimension,key,source');
        if (genders) await insertIgnore(db, 'audiences', aud(genders, 'genero', 'gender'), 'account_id,date,audience_type,dimension,key,source');
        if (!countries && !genders) log.warnings.push(`TikTok ${acc.handle}: sin datos de audiencia (requiere al menos 100 seguidores).`);

        // Videos (paginado por cursor)
        let cursor: number | undefined = undefined, more = true, guard = 0;
        while (more && guard++ < 20) {
          const page: any = await tt('business/video/list/', cred.access_token, { business_id: acc.external_id, fields: VIDEO_FIELDS, max_count: 20, ...(cursor ? { cursor } : {}) });
          for (const v of page.videos || []) {
            const { date: published, time: publishedTime } = ecDateTime(Number(v.create_time));
            if (published < ecDate(-Number(Deno.env.get('TIKTOK_LOOKBACK_DAYS') || 60))) { more = false; continue; }
            await insertIgnore(db, 'posts', [{ id: `tt_${v.item_id}`, external_id: v.item_id, url: v.share_url, platform: 'tiktok', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
              published_at: published, published_time: publishedTime, title: (v.caption || '').split('\n')[0].slice(0, 120) || '(sin texto)', format: 'tiktok', duration_s: num(v.video_duration), thumbnail_url: v.thumbnail_url || null, source: 'api', dedupe_key: `tiktok|${v.item_id}` }], 'dedupe_key');
            const { data: p } = await db.from('posts').select('id').eq('dedupe_key', `tiktok|${v.item_id}`).single();
            const rate = num(v.full_video_watched_rate);
            await insertIgnore(db, 'post_metrics', [{ post_id: p.id, captured_at: today, reach: num(v.reach), impressions: null, views: num(v.video_views), views_3s: null,
              avg_watch_s: num(v.average_time_watched), total_watch_s: num(v.total_time_watched), completion_rate: rate === null ? null : rate <= 1 ? rate * 100 : rate,
              likes: num(v.likes), comments: num(v.comments), shares: num(v.shares), saves: num(v.favorites), profile_visits: num(v.profile_views), clicks: num(v.website_clicks),
              leads: null, conversions: null, follows: num(v.new_followers), source: 'api', validation: 'validado' }], 'post_id,captured_at,source');
            log.posts++;
          }
          more = more && !!page.has_more; cursor = page.cursor;
        }
        log.accounts++;
      } catch (e) { log.errors.push(`${acc.handle}: ${(e as Error).message}`); }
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
