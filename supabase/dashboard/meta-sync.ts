import { createClient, SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
};
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY'))!, { auth: { persistSession: false } });
}

/** Solo pueden ejecutar: un administrador autenticado o el programador (cron) con su secreto. */
export async function authorize(req: Request, db: SupabaseClient): Promise<string> {
  const cron = Deno.env.get('CRON_SECRET');
  const hdr = req.headers.get('x-cron-secret');
  if (hdr) {
    if (cron && hdr === cron) return 'cron';
    const { data: ok } = await db.rpc('check_cron_secret', { s: hdr });
    if (ok === true) return 'cron';
  }
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
  if (!token) throw new Response('No autorizado', { status: 401 });
  const { data: { user } } = await db.auth.getUser(token);
  if (!user) throw new Response('No autorizado', { status: 401 });
  const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).single();
  if (prof?.role !== 'admin') throw new Response('Solo administradores pueden sincronizar', { status: 403 });
  return user.email || user.id;
}

/** Fecha local de Ecuador (UTC-5, sin horario de verano). */
export function ecDate(offsetDays = 0): string {
  const d = new Date(Date.now() - 5 * 3600 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}
/** Fecha y hora local de Ecuador (UTC-5, sin horario de verano) desde un timestamp ISO o unix (s). */
export function ecDateTime(ts: string | number): { date: string; time: string } {
  const ms = typeof ts === 'number' ? ts * 1000 : Date.parse(String(ts).replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
  const iso = new Date(ms - 5 * 3600 * 1000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export async function startRun(db: SupabaseClient, provider: string) {
  const { data } = await db.from('sync_runs').insert({ provider, status: 'running' }).select().single();
  return data?.id as string;
}
export async function endRun(db: SupabaseClient, id: string, status: string, detail: unknown) {
  await db.from('sync_runs').update({ status, finished_at: new Date().toISOString(), detail }).eq('id', id);
}

/** Inserta sin sobrescribir: las filas que ya existen (misma clave única) se ignoran. */
/** Copia la miniatura de la red al bucket público "thumbs" (las URLs de Meta caducan en días).
 *  Solo la primera vez por publicación; si falla, se deja la URL original y no se rompe la sincronización. */
export async function persistThumb(db: SupabaseClient, dedupeKey: string, src: string | null | undefined) {
  if (!src) return;
  const { data: p } = await db.from('posts').select('id,thumbnail_url').eq('dedupe_key', dedupeKey).single();
  if (!p || String(p.thumbnail_url || '').includes('/storage/v1/object/public/thumbs/')) return;
  try {
    const r = await fetch(src); if (!r.ok) return;
    const type = r.headers.get('content-type') || 'image/jpeg'; const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > 600_000) return; // una miniatura no debería pesar más; se evita llenar el almacenamiento
    const path = `${p.id}.${type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'}`;
    const up = await db.storage.from('thumbs').upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' });
    if (up.error) return;
    const url = db.storage.from('thumbs').getPublicUrl(path).data.publicUrl;
    await db.from('posts').update({ thumbnail_url: url }).eq('id', p.id);
  } catch { /* se conserva la URL original */ }
}
/** Foto del DÍA EN CURSO: se reemplaza en cada corrida del mismo día (las cifras siguen creciendo).
 *  Las fotos de días anteriores nunca se tocan: el historial sigue siendo de solo inserción. */
export async function upsertToday(db: SupabaseClient, table: string, rows: Record<string, unknown>[], onConflict: string) {
  if (!rows.length) return 0;
  const { error } = await db.from(table).upsert(rows, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
  return rows.length;
}
export async function insertIgnore(db: SupabaseClient, table: string, rows: Record<string, unknown>[], onConflict: string) {
  if (!rows.length) return 0;
  const { error, count } = await db.from(table).upsert(rows, { onConflict, ignoreDuplicates: true, count: 'exact' });
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? rows.length;
}

/** Convierte conteos por categoría en porcentajes (0–100). */
export function toPct(pairs: [string, number][]): [string, number][] {
  const tot = pairs.reduce((s, [, v]) => s + v, 0);
  return tot ? pairs.map(([k, v]) => [k, Math.round((v / tot) * 1000) / 10]) : [];
}

/** Unidad de un creador vigente en una fecha (conserva el histórico de reasignaciones). */
export async function unitFor(db: SupabaseClient, acc: { unit_id: string | null; creator_id: string | null }, date: string) {
  if (!acc.creator_id) return acc.unit_id;
  const { data } = await db.from('creator_assignments').select('unit_id,start_date,end_date').eq('creator_id', acc.creator_id).lte('start_date', date).order('start_date', { ascending: false });
  return (data || []).find((a: any) => !a.end_date || a.end_date >= date)?.unit_id ?? null;
}


const V = Deno.env.get('META_GRAPH_VERSION') || 'v27.0';
const G = `https://graph.facebook.com/${V}`;
const LOOKBACK_DAYS = Number(Deno.env.get('META_LOOKBACK_DAYS') || 60);
/** Límite de tiempo por corrida (plan gratuito: 150 s). Las cuentas pendientes siguen en la próxima corrida. */
const BUDGET_MS = Number(Deno.env.get('META_BUDGET_MS') || 110000);
let DEADLINE = 0;
const late = () => Date.now() > DEADLINE;

const IG_METRICS: Record<string, string[]> = {
  FEED: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'profile_visits', 'follows'],
  REELS: ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  STORY: ['reach', 'views', 'replies', 'shares', 'total_interactions', 'follows', 'profile_visits', 'navigation'],
};
const FB_POST_METRICS = ['post_total_media_view_unique', 'post_media_view', 'post_clicks'];

// Recorta por caracteres completos (no parte emojis) y quita caracteres que Postgres rechaza en JSON.
const cut = (s?: string) => Array.from((s || '').split('\n')[0]).slice(0, 120).join('').replace(/\u0000/g, '').replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
async function g(path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(`${G}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('access_token', token);
  const r = await fetch(u);
  const body = await r.json();
  if (body.error) throw new Error(`Meta ${path}: ${body.error.message} (código ${body.error.code})`);
  return body;
}
async function paged(path: string, token: string, params: Record<string, string>, max = 500) {
  const out: any[] = []; let res = await g(path, token, params);
  out.push(...(res.data || []));
  while (res.paging?.next && out.length < max) { const r = await fetch(res.paging.next); res = await r.json(); if (res.error) break; out.push(...(res.data || [])); }
  return out;
}
/** Pide métricas en bloque; si la API rechaza alguna, las pide una por una. */
async function insights(id: string, token: string, metrics: string[], extra: Record<string, string> = {}) {
  const pick = (data: any[]) => Object.fromEntries(data.map((m: any) => [m.name, m.total_value?.value ?? m.values?.[0]?.value ?? null]));
  try { return pick((await g(`${id}/insights`, token, { metric: metrics.join(','), ...extra })).data || []); }
  catch {
    const out: Record<string, unknown> = {};
    for (const m of metrics) { try { Object.assign(out, pick((await g(`${id}/insights`, token, { metric: m, ...extra })).data || [])); } catch { out[m] = null; } }
    return out;
  }
}
const formatOf = (mt: string, mpt: string) => (mpt === 'REELS' ? 'reel' : mt === 'CAROUSEL_ALBUM' ? 'carrusel' : mt === 'VIDEO' ? 'video' : mpt === 'STORY' ? 'historia' : 'imagen');

/**
 * Historias de Instagram: la API solo devuelve las historias activas (últimas 24 h).
 * Por eso esta parte corre cada 4 horas (cron "only":"stories"). Las métricas de una historia
 * se sobrescriben solo dentro del mismo día de captura, para quedarse con el valor más completo
 * antes de que expire; capturas de días distintos nunca se tocan.
 */
async function syncIgStories(db: any, acc: any, token: string, today: string, log: any) {
  const stories = await paged(`${acc.external_id}/stories`, token, { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url', limit: '50' });
  for (const m of stories) {
    const { date: published, time: publishedTime } = ecDateTime(m.timestamp);
    await insertIgnore(db, 'posts', [{ id: `ig_${m.id}`, external_id: m.id, url: m.permalink || null, platform: 'instagram', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
      published_at: published, published_time: publishedTime, title: cut(m.caption) || 'Historia', format: 'historia', thumbnail_url: m.thumbnail_url || null, source: 'api', dedupe_key: `instagram|${m.id}` }], 'dedupe_key');
    await persistThumb(db, `instagram|${m.id}`, m.thumbnail_url || m.media_url);
    const ins = await insights(m.id, token, IG_METRICS.STORY);
    const { data: p } = await db.from('posts').select('id').eq('dedupe_key', `instagram|${m.id}`).single();
    const row = { post_id: p.id, captured_at: today, reach: num(ins.reach), impressions: null, views: num(ins.views), views_3s: null, avg_watch_s: null, total_watch_s: null, completion_rate: null,
      likes: null, comments: num(ins.replies), shares: num(ins.shares), saves: null, profile_visits: num(ins.profile_visits), clicks: null, leads: null, conversions: null, follows: num(ins.follows), source: 'api', validation: 'validado' };
    const { error } = await db.from('post_metrics').upsert([row], { onConflict: 'post_id,captured_at,source' });
    if (error) throw new Error(`post_metrics (historia): ${error.message}`);
    log.stories = (log.stories || 0) + 1;
  }
}

/** Día calendario (Ecuador) al que corresponde un valor diario de Meta (end_time = fin del día). */
const dayOfEnd = (endTime: string) => new Date(new Date(endTime).getTime() - 86400000 + 12 * 3600000).toISOString().slice(0, 10);

/**
 * Historial de seguidores hacia atrás. Solo se insertan días que faltan (nunca se modifica un día guardado).
 * Facebook: page_follows entrega el total real por día (ventanas de 90 días, hasta 180 días atrás).
 * Instagram: follows_and_unfollows entrega ganados y perdidos por día (últimos 29 días); el total diario
 * no lo entrega, así que queda vacío en esos días (no se reconstruye).
 */
async function backfillFollowers(db: any, acc: any, token: string, log: any) {
  const { data: have } = await db.from('account_snapshots').select('date').eq('account_id', acc.id);
  const got = new Set((have || []).map((r: any) => r.date));
  const yesterday = ecDate(-1);
  const rows: any[] = [];
  if (acc.platform === 'facebook') {
    if (got.size >= 150) return;
    const now = Math.floor(Date.now() / 1000);
    for (let w = 0; w < 2; w++) {
      const until = now - w * 89 * 86400, since = until - 89 * 86400;
      let res: any;
      try { res = await g(`${acc.external_id}/insights`, token, { metric: 'page_follows,page_daily_follows_unique,page_daily_unfollows_unique', period: 'day', since: String(since), until: String(until) }); }
      catch (e) { log.warnings.push(`FB ${acc.handle}: historial de seguidores no disponible (${(e as Error).message}).`); return; }
      const by: Record<string, any> = {};
      for (const m of res.data || []) for (const v of m.values || []) { const d = dayOfEnd(v.end_time); (by[d] ||= {})[m.name] = num(v.value); }
      for (const [d, v] of Object.entries(by)) if (d <= yesterday && !got.has(d)) { got.add(d); rows.push({ account_id: acc.id, date: d, followers: v.page_follows ?? null, gained: v.page_daily_follows_unique ?? null, lost: v.page_daily_unfollows_unique ?? null, profile_visits: null, website_clicks: null, account_reach: null, source: 'api', validation: 'validado' }); }
    }
  } else {
    for (let i = 2; i <= 29; i++) {
      if (late()) { log.partial = true; break; }
      const d = ecDate(-i); if (got.has(d)) continue;
      const since = Math.floor(new Date(`${d}T05:00:00Z`).getTime() / 1000);
      try {
        const fu = await g(`${acc.external_id}/insights`, token, { metric: 'follows_and_unfollows', period: 'day', metric_type: 'total_value', breakdown: 'follow_type', since: String(since), until: String(since + 86400) });
        let gained: number | null = null, lost: number | null = null;
        for (const r of fu.data?.[0]?.total_value?.breakdowns?.[0]?.results || []) { if (r.dimension_values?.[0] === 'FOLLOWER') gained = num(r.value); if (r.dimension_values?.[0] === 'NON_FOLLOWER') lost = num(r.value); }
        if (gained === null && lost === null) continue;
        rows.push({ account_id: acc.id, date: d, followers: null, gained: gained ?? 0, lost: lost ?? 0, profile_visits: null, website_clicks: null, account_reach: null, source: 'api', validation: 'validado' });
      } catch { break; }
    }
  }
  if (rows.length) { await insertIgnore(db, 'account_snapshots', rows, 'account_id,date,source'); log.backfill = (log.backfill || 0) + rows.length; }
}

/**
 * Comentarios de una publicación de Instagram: cuántos comentarios de personas hay (sin contar los de la propia cuenta)
 * y cuántos tienen al menos una respuesta de la cuenta. Es el estado actual (se reemplaza en cada corrida), no histórico.
 */
async function syncIgComments(db: any, postId: string, mediaId: string, owner: string, token: string) {
  const rows = await paged(`${mediaId}/comments`, token, { fields: 'id,username,timestamp,replies.limit(50){username}', limit: '50' }, 300);
  const own = (u: string) => (u || '').toLowerCase() === (owner || '').toLowerCase();
  const people = rows.filter((c: any) => !own(c.username));
  // Sin el permiso instagram_manage_comments Meta no entrega el autor de comentarios y respuestas:
  // entonces no se puede saber si respondió la cuenta y "respondidos" queda en null (No disponible), nunca en 0.
  const known = rows.every((c: any) => c.username) && rows.every((c: any) => (c.replies?.data || []).every((r: any) => r.username));
  const answered = known ? people.filter((c: any) => (c.replies?.data || []).some((r: any) => own(r.username))).length : null;
  const last = people.reduce((m: string | null, c: any) => (!m || c.timestamp > m ? c.timestamp : m), null);
  const { error } = await db.from('post_comment_stats').upsert([{ post_id: postId, comments_top: people.length, answered, unanswered: answered === null ? null : people.length - answered, last_comment_at: last, checked_at: new Date().toISOString(), source: 'api' }], { onConflict: 'post_id' });
  if (error) throw new Error(`post_comment_stats: ${error.message}`);
}

async function syncInstagram(db: any, acc: any, token: string, today: string, withDemo: boolean, log: any) {
  await syncIgStories(db, acc, token, today, log);
  const yesterday = ecDate(-1);
  const prof = await g(acc.external_id, token, { fields: 'followers_count,username' });
  let gained: number | null = null, lost: number | null = null, reach: number | null = null;
  try {
    const since = String(Math.floor(new Date(`${yesterday}T05:00:00Z`).getTime() / 1000)), until = String(Number(since) + 86400);
    const fu = await g(`${acc.external_id}/insights`, token, { metric: 'follows_and_unfollows', period: 'day', metric_type: 'total_value', breakdown: 'follow_type', since, until });
    for (const r of fu.data?.[0]?.total_value?.breakdowns?.[0]?.results || []) { if (r.dimension_values?.[0] === 'FOLLOWER') gained = num(r.value); if (r.dimension_values?.[0] === 'NON_FOLLOWER') lost = num(r.value); }
    const re = await g(`${acc.external_id}/insights`, token, { metric: 'reach', period: 'day', metric_type: 'total_value', since, until });
    reach = num(re.data?.[0]?.total_value?.value);
  } catch (e) { log.warnings.push(`IG ${acc.handle}: seguidores ganados/perdidos no disponibles (${(e as Error).message}). Meta no los entrega a cuentas con menos de 100 seguidores.`); }
  await insertIgnore(db, 'account_snapshots', [{ account_id: acc.id, date: yesterday, followers: num(prof.followers_count), gained, lost, profile_visits: null, website_clicks: null, account_reach: reach, source: 'api', validation: 'validado' }], 'account_id,date,source');

  await backfillFollowers(db, acc, token, log);
  const sinceTs = String(Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86400);
  const media = await paged(`${acc.external_id}/media`, token, { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url', since: sinceTs, limit: '50' });
  for (const m of media) {
    if (late()) { log.partial = true; break; }
    const { date: published, time: publishedTime } = ecDateTime(m.timestamp);
    const postId = `ig_${m.id}`;
    await insertIgnore(db, 'posts', [{ id: postId, external_id: m.id, url: m.permalink, platform: 'instagram', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
      published_at: published, published_time: publishedTime, title: cut(m.caption) || '(sin texto)', format: formatOf(m.media_type, m.media_product_type), thumbnail_url: m.thumbnail_url || (m.media_type === 'IMAGE' || m.media_type === 'CAROUSEL_ALBUM' ? m.media_url : null) || null, source: 'api', dedupe_key: `instagram|${m.id}` }], 'dedupe_key');
    await persistThumb(db, `instagram|${m.id}`, m.thumbnail_url || m.media_url);
    const kind = m.media_product_type === 'REELS' ? 'REELS' : 'FEED';
    const ins = await insights(m.id, token, IG_METRICS[kind]);
    const avgMs = num(ins.ig_reels_avg_watch_time), totMs = num(ins.ig_reels_video_view_total_time);
    const { data: p } = await db.from('posts').select('id').eq('dedupe_key', `instagram|${m.id}`).single();
    await upsertToday(db, 'post_metrics', [{ post_id: p.id, captured_at: today, reach: num(ins.reach), impressions: null, views: num(ins.views), views_3s: null,
      avg_watch_s: avgMs === null ? null : avgMs / 1000, total_watch_s: totMs === null ? null : totMs / 1000, completion_rate: null,
      likes: num(ins.likes), comments: num(ins.comments), shares: num(ins.shares), saves: num(ins.saved), profile_visits: num(ins.profile_visits), clicks: null, leads: null, conversions: null, follows: num(ins.follows), source: 'api', validation: 'validado' }], 'post_id,captured_at,source');
    if ((num(ins.comments) ?? 0) > 0 && !late()) {
      try { await syncIgComments(db, p.id, m.id, prof.username || acc.handle, token); log.comments = (log.comments || 0) + 1; }
      catch (e) { if (!log.commentsWarn) { log.commentsWarn = true; log.warnings.push(`IG ${acc.handle}: comentarios no disponibles (${(e as Error).message}).`); } }
    }
    log.posts++;
  }

  if (withDemo) {
    for (const [metric, type] of [['follower_demographics', 'seguidores'], ['engaged_audience_demographics', 'interaccion']] as const) {
      for (const [bd, dim] of [['age', 'edad'], ['gender', 'genero'], ['city', 'ciudad'], ['country', 'pais']] as const) {
        try {
          const r = await g(`${acc.external_id}/insights`, token, { metric, period: 'lifetime', metric_type: 'total_value', breakdown: bd, timeframe: 'this_month' });
          const pairs: [string, number][] = (r.data?.[0]?.total_value?.breakdowns?.[0]?.results || []).map((x: any) => [String(x.dimension_values[0]), Number(x.value)]);
          const label = (k: string) => (dim === 'genero' ? ({ F: 'Mujer', M: 'Hombre', U: 'No especificado' } as any)[k] || k : k);
          await insertIgnore(db, 'audiences', toPct(pairs).map(([k, v]) => ({ account_id: acc.id, date: today, audience_type: type, dimension: dim, key: label(k), value_pct: v, source: 'api' })), 'account_id,date,audience_type,dimension,key,source');
        } catch (e) { log.warnings.push(`IG ${acc.handle} ${metric}/${bd}: ${(e as Error).message}`); }
      }
    }
  }
}

/** Comentarios de una publicación de Facebook: igual que Instagram, pero la "propia cuenta" es la página (from.id). */
async function syncFbComments(db: any, postId: string, fbId: string, pageId: string, token: string) {
  const rows = await paged(`${fbId}/comments`, token, { fields: 'id,from{id},created_time,comments.limit(50){from{id}}', filter: 'toplevel', limit: '50' }, 300);
  const own = (c: any) => c.from?.id === pageId;
  const people = rows.filter((c: any) => !own(c));
  // Sin pages_read_user_content Meta no entrega "from": entonces "respondidos" queda en null (No disponible), nunca en 0.
  const known = rows.every((c: any) => c.from?.id) && rows.every((c: any) => (c.comments?.data || []).every((r: any) => r.from?.id));
  const answered = known ? people.filter((c: any) => (c.comments?.data || []).some(own)).length : null;
  const last = people.reduce((m: string | null, c: any) => (!m || c.created_time > m ? c.created_time : m), null);
  const { error } = await db.from('post_comment_stats').upsert([{ post_id: postId, comments_top: people.length, answered, unanswered: answered === null ? null : people.length - answered, last_comment_at: last, checked_at: new Date().toISOString(), source: 'api' }], { onConflict: 'post_id' });
  if (error) throw new Error(`post_comment_stats: ${error.message}`);
}

async function syncFacebook(db: any, acc: any, userToken: string, today: string, log: any) {
  const yesterday = ecDate(-1);
  const page = await g(acc.external_id, userToken, { fields: 'access_token,followers_count,name' });
  const token = page.access_token || userToken;
  const day = await insights(acc.external_id, token, ['page_daily_follows_unique', 'page_daily_unfollows_unique', 'page_total_media_view_unique'], { period: 'day', since: yesterday, until: today });
  await insertIgnore(db, 'account_snapshots', [{ account_id: acc.id, date: yesterday, followers: num(page.followers_count), gained: num(day.page_daily_follows_unique), lost: num(day.page_daily_unfollows_unique),
    profile_visits: null, website_clicks: null, account_reach: num(day.page_total_media_view_unique), source: 'api', validation: 'validado' }], 'account_id,date,source');
  await backfillFollowers(db, acc, token, log);
  const since = ecDate(-LOOKBACK_DAYS);
  const posts = await paged(`${acc.external_id}/posts`, token, { fields: 'id,message,created_time,permalink_url,full_picture,attachments{media_type},shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)', since, limit: '50' });
  for (const m of posts) {
    if (late()) { log.partial = true; break; }
    const mt = m.attachments?.data?.[0]?.media_type || '';
    await insertIgnore(db, 'posts', [{ id: `fb_${m.id}`, external_id: m.id, url: m.permalink_url, platform: 'facebook', account_id: acc.id, creator_id: null, unit_id: acc.unit_id,
      published_at: ecDateTime(m.created_time).date, published_time: ecDateTime(m.created_time).time, title: cut(m.message) || '(sin texto)', format: /video/i.test(mt) ? 'video' : /album/i.test(mt) ? 'carrusel' : 'imagen', thumbnail_url: m.full_picture || null, source: 'api', dedupe_key: `facebook|${m.id}` }], 'dedupe_key');
    await persistThumb(db, `facebook|${m.id}`, m.full_picture);
    const ins = await insights(m.id, token, FB_POST_METRICS, { period: 'lifetime' });
    const { data: p } = await db.from('posts').select('id').eq('dedupe_key', `facebook|${m.id}`).single();
    await upsertToday(db, 'post_metrics', [{ post_id: p.id, captured_at: today, reach: num(ins.post_total_media_view_unique), impressions: null, views: num(ins.post_media_view),
      likes: num(m.reactions?.summary?.total_count), comments: num(m.comments?.summary?.total_count), shares: num(m.shares?.count ?? 0), saves: null, // Facebook no entrega guardados
      clicks: num(ins.post_clicks), profile_visits: null, leads: null, conversions: null, follows: null, source: 'api', validation: 'validado' }], 'post_id,captured_at,source');
    if (num(m.comments?.summary?.total_count) > 0 && !late()) {
      try { await syncFbComments(db, p.id, m.id, acc.external_id, token); log.comments = (log.comments || 0) + 1; }
      catch (e) { log.warnings.push(`comentarios ${acc.handle}: ${(e as Error).message}`); }
    }
    log.posts++;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  let runId = '';
  try {
    const who = await authorize(req, db);
    const token = Deno.env.get('META_ACCESS_TOKEN');
    if (!token) return json({ error: 'Falta el secreto META_ACCESS_TOKEN. Ver docs/INTEGRACIONES.md' }, 400);
    const body = await req.json().catch(() => ({}));
    runId = await startRun(db, 'meta-sync');
    const today = ecDate(0);
    const withDemo = body.mode === 'manual' || new Date().getUTCDay() === 1;
    const { data: accounts } = await db.from('social_accounts').select('*').eq('api_enabled', true).in('platform', ['instagram', 'facebook']).not('external_id', 'is', null).order('last_sync_at', { ascending: true, nullsFirst: true });
    DEADLINE = Date.now() + BUDGET_MS;
    const log: any = { by: who, accounts: 0, posts: 0, stories: 0, warnings: [] as string[], errors: [] as string[] };
    for (const acc of accounts || []) {
      if (late()) { log.pending = (log.pending || 0) + 1; continue; }
      try {
        if (body.only !== 'stories') await db.from('social_accounts').update({ last_sync_at: new Date().toISOString() }).eq('id', acc.id);
        if (body.only === 'stories') { if (acc.platform === 'instagram') { await syncIgStories(db, acc, token, today, log); log.accounts++; } continue; }
        if (acc.platform === 'instagram') await syncInstagram(db, acc, token, today, withDemo, log); else await syncFacebook(db, acc, token, today, log); log.accounts++;
      }
      catch (e) { log.errors.push(`${acc.platform} ${acc.handle}: ${(e as Error).message}`); }
    }
    await db.from('imports').insert({ dataset: 'api_meta', source_id: 'meta_graph', source: 'api', user_name: who, period_to: today, status: log.errors.length ? 'con_advertencias' : 'validado', rows_ok: log.posts + log.stories, notes: [...log.errors, ...log.warnings].slice(0, 20).join(' | ') || null });
    await endRun(db, runId, log.errors.length ? (log.accounts ? 'parcial' : 'error') : 'ok', log);
    return json(log);
  } catch (e) {
    if (e instanceof Response) return e;
    if (runId) await endRun(db, runId, 'error', { error: (e as Error).message });
    return json({ error: (e as Error).message }, 500);
  }
});
