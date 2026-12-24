// TikTok: llamadas y conversión de datos. Dos vías, según la app con la que autorizó cada cuenta:
// · 'display'  → TikTok for Developers (Login Kit + Display API). Funciona en modo Sandbox, sin revisión, hasta 10 cuentas. Métricas básicas.
// · 'business' → API for Business (Accounts API). Requiere aprobación. Agrega alcance, tiempo de visualización y audiencia.
// Sin dependencias de Deno para poder probarlo con node --test.
// Cada cuenta de TikTok autoriza por separado: se guarda un token por cuenta (fila 'tiktok:<open_id>').
export const API = 'https://business-api.tiktok.com/open_api/v1.3';
export const credId = (openId: string) => `tiktok:${openId}`;
export const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// Los campos "extra" exigen permisos o registro de empresa verificado. Si TikTok los rechaza, se repite la consulta solo con los básicos.
export const ACCOUNT_BASIC = ['username', 'display_name', 'followers_count'];
export const ACCOUNT_DAILY = ['daily_new_followers', 'daily_lost_followers'];
export const ACCOUNT_AUDIENCE = ['audience_ages', 'audience_genders', 'audience_countries', 'audience_cities'];
export const ACCOUNT_EXTRA = ['profile_views'];
export const VIDEO_BASIC = ['item_id', 'create_time', 'thumbnail_url', 'share_url', 'caption', 'video_duration', 'video_views', 'likes', 'comments', 'shares'];
export const VIDEO_INSIGHTS = ['media_type', 'reach', 'favorites', 'total_time_watched', 'average_time_watched', 'full_video_watched_rate', 'new_followers'];
export const VIDEO_EXTRA = ['profile_views', 'website_clicks'];

export class TikTokError extends Error { code: number; constructor(path: string, msg: string, code: number) { super(`TikTok ${path}: ${msg} (código ${code})`); this.code = code; } }

export async function tt(path: string, token: string, params: Record<string, unknown>) {
  const u = new URL(`${API}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(u, { headers: { 'Access-Token': token } });
  const body = await r.json();
  if (body.code !== 0) throw new TikTokError(path, body.message, body.code);
  return body.data || {};
}

/** Prueba grupos de campos del más completo al básico. Solo reintenta si TikTok rechaza los campos o permisos, no por token vencido o límite de uso. */
export async function withFallback<T>(sets: string[][], call: (fields: string[]) => Promise<T>, onDrop: (missing: string[], why: string) => void): Promise<{ data: T; fields: string[] }> {
  for (let i = 0; ; i++) {
    try { return { data: await call(sets[i]), fields: sets[i] }; }
    catch (e) {
      const retry = e instanceof TikTokError && [40001, 40002].includes(e.code) && i < sets.length - 1;
      if (!retry) throw e;
      onDrop(sets[i].filter((f) => !sets[i + 1].includes(f)), (e as Error).message);
    }
  }
}

/** Un registro por día. Los días sin total de seguidores se omiten: TikTok tarda 24–48 h y un día guardado no se vuelve a escribir. */
export function mapDaily(accountId: string, info: any) {
  return (info.metrics || []).filter((d: any) => d.date && n(d.followers_count) !== null).map((d: any) => ({
    account_id: accountId, date: d.date, followers: n(d.followers_count), gained: n(d.daily_new_followers), lost: n(d.daily_lost_followers),
    profile_visits: n(d.profile_views), website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }));
}

const GENDER: Record<string, string> = { Female: 'Mujer', Male: 'Hombre', Other: 'Otro' };
/** Distribución de la audiencia en porcentaje (TikTok entrega fracciones: 0.25 = 25 %). No se reparte el resto: las ciudades son solo las principales. */
export function mapAudience(accountId: string, date: string, info: any) {
  const out: any[] = [];
  for (const [field, dimension, key] of [['audience_ages', 'edad', 'age'], ['audience_genders', 'genero', 'gender'], ['audience_countries', 'pais', 'country'], ['audience_cities', 'ciudad', 'city_name']]) {
    for (const x of info[field] || []) {
      const v = n(x.percentage); if (v === null || !x[key]) continue;
      out.push({ account_id: accountId, date, audience_type: 'seguidores', dimension, key: dimension === 'genero' ? GENDER[x[key]] || x[key] : String(x[key]), value_pct: Math.round(v * 1000) / 10, source: 'api' });
    }
  }
  return out;
}

/** Publicación y métricas. "when" es la fecha y hora de Ecuador ya convertida. */
export function mapPost(acc: { id: string; unit_id: string | null }, v: any, when: { date: string; time: string }) {
  return { id: `tt_${v.item_id}`, external_id: String(v.item_id), url: v.share_url || null, platform: 'tiktok', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
    published_at: when.date, published_time: when.time, title: String(v.caption || '').split('\n')[0].slice(0, 120) || '(sin texto)',
    format: v.media_type === 'PHOTO' ? 'carrusel' : 'tiktok', duration_s: n(v.video_duration), thumbnail_url: v.thumbnail_url || null, source: 'api', dedupe_key: `tiktok|${v.item_id}` };
}
export function mapMetrics(postId: string, capturedAt: string, v: any) {
  const rate = n(v.full_video_watched_rate);
  return { post_id: postId, captured_at: capturedAt, reach: n(v.reach), impressions: null, views: n(v.video_views), views_3s: null,
    avg_watch_s: n(v.average_time_watched), total_watch_s: n(v.total_time_watched), completion_rate: rate === null ? null : Math.round(rate * 1000) / 10,
    likes: n(v.likes), comments: n(v.comments), shares: n(v.shares), saves: n(v.favorites), profile_visits: n(v.profile_views), clicks: n(v.website_clicks),
    leads: null, conversions: null, follows: n(v.new_followers), source: 'api', validation: 'validado' };
}

const norm = (h: string) => String(h || '').trim().replace(/^@/, '').toLowerCase();
/** Cuenta de ARTI que corresponde a la que autorizó: por open_id o, si no, por nombre de usuario. */
export function matchAccount(accounts: any[], openId: string, username: string | null) {
  return accounts.find((a) => a.external_id === openId) || (username ? accounts.find((a) => norm(a.handle) === norm(username)) : null) || null;
}

/** Id del video dentro de un enlace de TikTok (para reconocer publicaciones que ya se habían importado por archivo). */
export const idFromUrl = (url: string | null) => String(url || '').match(/\/(?:video|photo)\/(\d+)/)?.[1] || null;

// ---------- Vía 'display' ----------
export const OPEN_API = 'https://open.tiktokapis.com/v2';
export const DISPLAY_SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';
export const DISPLAY_VIDEO = ['id', 'create_time', 'title', 'video_description', 'duration', 'cover_image_url', 'share_url', 'view_count', 'like_count', 'comment_count', 'share_count'];

/** Pide o renueva el permiso de una cuenta. Devuelve { access_token, refresh_token, expires_in, open_id… }. */
export async function displayToken(params: Record<string, string>) {
  const r = await fetch(`${OPEN_API}/oauth/token/`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  const b = await r.json();
  if (!b.access_token) throw new Error(b.error_description || b.error?.message || b.message || 'respuesta sin permiso');
  return b;
}
export async function display(path: string, token: string, fields: string[], body?: Record<string, unknown>) {
  const r = await fetch(`${OPEN_API}/${path}?fields=${fields.join(',')}`, { method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const b = await r.json();
  if (b.error && b.error.code !== 'ok') throw new Error(`TikTok ${path}: ${b.error.message || b.error.code} (${b.error.code})`);
  return b.data || {};
}
/** Lleva un video de la Display API a los nombres de la Accounts API. Lo que esta vía no entrega queda sin dato, nunca en cero. */
export const fromDisplay = (v: any) => ({ item_id: v.id, create_time: v.create_time, caption: v.video_description || v.title, share_url: v.share_url, thumbnail_url: v.cover_image_url,
  video_duration: v.duration, media_type: /\/photo\//.test(v.share_url || '') ? 'PHOTO' : 'VIDEO', video_views: v.view_count, likes: v.like_count, comments: v.comment_count, shares: v.share_count });
export const userFromUrl = (url: string | null) => String(url || '').match(/tiktok\.com\/@([\w.]+)/)?.[1] || null;
