// Conector de TikTok de punta a punta con respuestas simuladas (no usa claves ni la API real).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundle } from '../supabase/dashboard/build.mjs';

// Base de datos en memoria con lo mínimo del cliente de Supabase que usan las funciones.
function fakeDb(T) {
  const from = (t) => {
    T[t] ||= []; let rows = () => T[t], op = null; const fs = [];
    const run = () => { const hit = T[t].filter((r) => fs.every((f) => f(r)));
      if (op?.k === 'update') { hit.forEach((r) => Object.assign(r, op.v)); return { data: null, error: null }; }
      return { data: hit, error: null }; };
    const q = { select: () => q, order: () => q, limit: () => q,
      eq: (c, v) => (fs.push((r) => r[c] === v), q), in: (c, v) => (fs.push((r) => v.includes(r[c])), q), not: (c) => (fs.push((r) => r[c] != null), q),
      update: (v) => (op = { k: 'update', v }, q),
      insert: (v) => { const a = [v].flat().map((x) => ({ id: `${t}${T[t].length}`, ...x })); T[t].push(...a); fs.push((r) => a.includes(r)); return q; },
      upsert: (v, o = {}) => { for (const x of [v].flat()) { const ks = (o.onConflict || 'id').split(','); const e = T[t].find((r) => ks.every((k) => r[k] === x[k])); if (!e) T[t].push({ ...x }); else if (!o.ignoreDuplicates) Object.assign(e, x); } return Promise.resolve({ error: null }); },
      single: async () => ({ data: run().data?.[0] || null, error: null }), maybeSingle: async () => ({ data: run().data?.[0] || null, error: null }), then: (ok, ko) => Promise.resolve(run()).then(ok, ko) };
    return q;
  };
  return { from, rpc: async () => ({ data: false }), auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p) => ({ data: { publicUrl: `https://x/storage/v1/object/public/thumbs/${p}` } }) }) } };
}
const ENV = { TIKTOK_APP_ID: 'app', TIKTOK_APP_SECRET: 'sec', TIKTOK_REDIRECT_URI: 'https://r/', TIKTOK_STATE: 'st', CRON_SECRET: 'cr' };
async function load(fn, T, api) {
  const dir = mkdtempSync(join(tmpdir(), 'tt-')); const file = join(dir, `${fn}.ts`);
  writeFileSync(file, bundle(fn).replace(/^import \{ createClient.*$/m, 'const createClient: any = () => (globalThis as any).__db; type SupabaseClient = any;'));
  let handler; globalThis.__db = fakeDb(T); globalThis.Deno = { env: { get: (k) => ENV[k] }, serve: (h) => { handler = h; } };
  globalThis.fetch = async (u, o) => { const r = api(new URL(u), o); return r instanceof Response ? r : new Response(JSON.stringify(r)); };
  try { await import(pathToFileURL(file).href); } finally { rmSync(dir, { recursive: true }); }
  return handler;
}
const cron = () => new Request('https://f/tiktok-sync', { method: 'POST', headers: { 'x-cron-secret': 'cr' } });
const ts = (d) => String(Math.floor(Date.now() / 1000) - d * 86400);

test('los archivos para pegar en Supabase están al día', () => {
  for (const fn of ['tiktok-auth', 'tiktok-sync']) assert.equal(readFileSync(new URL(`../supabase/dashboard/${fn}.ts`, import.meta.url), 'utf8'), bundle(fn));
});

test('autorizar: rechaza un state ajeno, guarda un token por cuenta y conecta la cuenta existente', async () => {
  const T = { social_accounts: [{ id: 'a1', platform: 'tiktok', handle: '@UTE_oficial', external_id: null, api_enabled: false }] }; let n = 0;
  const h = await load('tiktok-auth', T, (u) => (u.pathname.endsWith('/token/') ? { code: 0, data: { access_token: `t${++n}`, refresh_token: 'r', expires_in: 86400, open_id: `o${n}` } } : { code: 0, data: { username: n === 1 ? 'ute_oficial' : 'ute_fcsee' } }));
  assert.equal((await h(new Request('https://f/?auth_code=x&state=otro'))).status, 400); assert.equal(n, 0);
  const res = await h(new Request('https://f/?auth_code=x&state=st')); const txt = await res.text();
  assert.equal(res.status, 200); assert.ok(!/t1|sec/.test(txt), 'la página no muestra claves');
  assert.equal(T.social_accounts[0].external_id, 'o1'); assert.equal(T.social_accounts[0].api_enabled, true);
  await h(new Request('https://f/?auth_code=y&state=st'));
  assert.deepEqual(T.integration_credentials.map((c) => [c.id, c.access_token]), [['tiktok:o1', 't1'], ['tiktok:o2', 't2']]);
  assert.equal(T.social_accounts[1].handle, 'ute_fcsee');
});

test('sincronizar: publicaciones de cada cuenta con su token, sin duplicar lo importado', async () => {
  const future = new Date(Date.now() + 8e7).toISOString();
  const T = { social_accounts: ['o1', 'o2'].map((o, i) => ({ id: `a${i + 1}`, platform: 'tiktok', handle: `c${i + 1}`, external_id: o, api_enabled: true, unit_id: 'u' })),
    integration_credentials: [{ id: 'tiktok:o1', access_token: 't1', refresh_token: 'r1', expires_at: future }, { id: 'tiktok:o2', access_token: 'viejo', refresh_token: 'r2', expires_at: '2020-01-01' }],
    posts: [{ id: 'imp', account_id: 'a1', source: 'import', url: 'https://www.tiktok.com/@c1/video/102', dedupe_key: 'tiktok|https://www.tiktok.com/@c1/video/102' }] };
  const seen = [];
  const h = await load('tiktok-sync', T, (u, o) => {
    if (u.pathname.endsWith('/refresh_token/')) return { code: 0, data: { access_token: 't2', refresh_token: 'r2b', expires_in: 86400 } };
    if (u.pathname.endsWith('.jpg')) return new Response(new Uint8Array(3), { headers: { 'content-type': 'image/jpeg' } });
    const id = u.searchParams.get('business_id'); assert.equal(o.headers['Access-Token'], id === 'o1' ? 't1' : 't2'); const fields = JSON.parse(u.searchParams.get('fields'));
    if (fields.includes('profile_views')) return { code: 40001, message: 'sin permiso' };
    if (u.pathname.endsWith('business/get/')) return { code: 0, data: { username: id, metrics: [{ date: '2026-12-20', followers_count: 100, daily_new_followers: 5, daily_lost_followers: 2 }, { date: '2026-12-21', followers_count: null }], audience_genders: [{ gender: 'Female', percentage: 0.6 }], audience_cities: [{ city_name: 'Quito', percentage: 0.25 }] } };
    seen.push([id, u.searchParams.get('cursor')]);
    const p = id === 'o1' ? 100 : 200;
    if (!u.searchParams.get('cursor')) return { code: 0, data: { has_more: true, cursor: 5, videos: [{ item_id: `${p + 1}`, create_time: ts(1), caption: 'Hola\nmás', share_url: 'https://s', thumbnail_url: 'https://i/a.jpg', video_views: 50, reach: 40, likes: 0, full_video_watched_rate: 0.0395 }, { item_id: `${p + 2}`, create_time: ts(3), media_type: 'PHOTO', video_views: 9 }] } };
    return { code: 0, data: { has_more: true, cursor: 6, videos: [{ item_id: `${p + 3}`, create_time: ts(500) }] } };
  });
  const log = await (await h(cron())).json();
  assert.deepEqual(log.errors, []); assert.equal(log.accounts, 2); assert.equal(log.posts, 4);
  assert.equal(seen.length, 4, 'se detiene al llegar a publicaciones fuera del periodo');
  assert.deepEqual(T.posts.map((p) => [p.id, p.account_id]), [['imp', 'a1'], ['tt_101', 'a1'], ['tt_201', 'a2'], ['tt_202', 'a2']]);
  const m = T.post_metrics.find((x) => x.post_id === 'tt_101'); assert.equal(m.completion_rate, 4); assert.equal(m.likes, 0); assert.equal(m.saves, null); assert.equal(m.profile_visits, null);
  assert.ok(T.post_metrics.some((x) => x.post_id === 'imp' && x.views === 9));
  assert.equal(T.posts[1].creator_id, null); assert.equal(T.posts[1].title, 'Hola'); assert.equal(T.posts[3].format, 'carrusel');
  assert.deepEqual(T.account_snapshots.filter((x) => x.account_id === 'a1').map((x) => [x.followers, x.gained, x.lost]), [[100, 5, 2]]);
  assert.equal(T.audiences.find((x) => x.dimension === 'ciudad').value_pct, 25);
  assert.equal(T.integration_credentials[1].refresh_token, 'r2b');
  await h(cron()); assert.equal(T.posts.length, 4); assert.equal(T.post_metrics.length, 4);
});

test('si una cuenta falla, las demás se sincronizan y el error queda registrado', async () => {
  const T = { social_accounts: [{ id: 'a1', platform: 'tiktok', handle: 'sinpermiso', external_id: 'o9', api_enabled: true }, { id: 'a2', platform: 'tiktok', handle: 'ok', external_id: 'o1', api_enabled: true }],
    integration_credentials: [{ id: 'tiktok:o1', access_token: 't', refresh_token: 'r', expires_at: new Date(Date.now() + 8e7).toISOString() }] };
  const h = await load('tiktok-sync', T, () => ({ code: 0, data: {} }));
  const log = await (await h(cron())).json();
  assert.equal(log.accounts, 1); assert.match(log.errors[0], /sinpermiso.*autorizó/); assert.equal(T.sync_runs[0].status, 'parcial');
});
