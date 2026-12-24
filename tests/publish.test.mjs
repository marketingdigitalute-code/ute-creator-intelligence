// Publicación automática: función completa con respuestas simuladas de Meta (no usa claves ni publica nada).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundle } from '../supabase/dashboard/build.mjs';
import { changesSince, checkPiece, jobOf, liveJob, firstSlot, missingPlatforms, needList, pairAccount, scheduledOf, slots, staleJob, tiktokNote, tiktokState } from '../js/core/publish.js';
import { changed } from '../js/core/fresh.js';

function fakeDb(T) {
  const from = (t) => {
    T[t] ||= []; let op = null; const fs = [];
    const run = () => { const hit = T[t].filter((r) => fs.every((f) => f(r))); if (op) hit.forEach((r) => Object.assign(r, structuredClone(op))); return { data: hit, error: null }; };
    const q = { select: () => q, limit: () => q, eq: (c, v) => (fs.push((r) => r[c] === v), q), in: (c, v) => (fs.push((r) => v.includes(r[c])), q), is: (c, v) => (fs.push((r) => (r[c] ?? null) === v), q), lt: (c, v) => (fs.push((r) => r[c] < v), q),
      contains: (c, v) => (fs.push((r) => JSON.parse(v).every((x) => (r[c] || []).some((y) => y.path === x.path))), q),
      update: (v) => (op = v, q), upsert: async (v, o) => { for (const x of v) if (!T[t].some((r) => r[o.onConflict] === x[o.onConflict])) T[t].push(x); return { error: null }; },
      single: async () => ({ data: run().data[0] || null }), maybeSingle: async () => ({ data: run().data[0] || null }), then: (ok, ko) => Promise.resolve(run()).then(ok, ko) };
    return q;
  };
  return { from, rpc: async (fn) => { if (fn !== 'claim_publish_jobs') return { data: false }; const d = T.publish_jobs.filter((j) => ['programado', 'publicando'].includes(j.status)); d.forEach((j) => { j.status = 'publicando'; }); return { data: structuredClone(d), error: null }; },
    auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `https://files/${p}` } }), remove: async (p) => { (T.removed ||= []).push(...p); return { error: null }; } }) } };
}
const PAGE = { id: 'P', access_token: 'page-token', tasks: ['CREATE_CONTENT'], instagram_business_account: { id: 'IG' } };
async function load(T, api, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-')); const file = join(dir, 'f.ts');
  writeFileSync(file, bundle('auto-publish').replace(/^import \{ createClient.*$/m, 'const createClient: any = () => (globalThis as any).__db; type SupabaseClient = any;'));
  let h; const E = { META_PUBLISH_TOKEN: 'tok', CRON_SECRET: 'cr', ...env }; globalThis.__db = fakeDb(T); globalThis.Deno = { env: { get: (k) => E[k] }, serve: (x) => { h = x; } };
  const calls = [];
  globalThis.fetch = async (u, o = {}) => {
    u = new URL(u); if (u.pathname.endsWith('/me/accounts')) return Response.json({ data: [PAGE] });
    if (u.host === 'files') return new Response(new Uint8Array(5), { headers: { 'content-length': '5' } });
    const c = { m: o.method || 'GET', path: u.pathname.replace('/v27.0', ''), p: Object.fromEntries(o.body instanceof URLSearchParams ? o.body : u.searchParams), h: o.headers, host: u.host };
    calls.push(c); const r = api(c); if (r instanceof Error) throw r; return Response.json(r);
  };
  try { await import(pathToFileURL(file).href); } finally { rmSync(dir, { recursive: true }); }
  const tick = async (secret = 'cr', body = {}) => h(new Request('https://f/', { method: 'POST', headers: { 'x-cron-secret': secret }, body: JSON.stringify(body) }));
  return { tick, calls, posts: () => calls.filter((c) => c.m === 'POST').map((c) => c.path) };
}
const base = (platform, format, media, extra = {}) => ({
  social_accounts: [{ id: 'a', platform, handle: 'ute', external_id: platform === 'instagram' ? 'IG' : 'P', unit_id: 'u', api_enabled: true }],
  content_plan: [{ id: 'pl', creator_id: 'c1', title: 'T', topic: 'Eventos', status: 'aprobado', media }],
  publish_jobs: [{ id: 'j', plan_id: 'pl', account_id: 'a', platform, format, caption: 'Hola\n#ute', media, step: {}, tries: 0, status: 'programado', scheduled_at: new Date().toISOString(), ...extra }] });
const jpg = (p) => ({ path: p, type: 'image/jpeg' }), mp4 = { path: 'v.mp4', type: 'video/mp4' };

test('el archivo para pegar en Supabase está al día', () => assert.equal(readFileSync(new URL('../supabase/dashboard/auto-publish.ts', import.meta.url), 'utf8'), bundle('auto-publish')));

test('sin el secreto correcto no se ejecuta nada', async () => {
  const T = base('instagram', 'imagen', [jpg('a.jpg')]); const f = await load(T, () => assert.fail());
  assert.equal((await f.tick('malo')).status, 401); assert.equal(T.publish_jobs[0].status, 'programado');
});

test('Instagram: reel espera a que se procese, sale una vez y queda con su creador', async () => {
  const T = base('instagram', 'reel', [mp4]); let st = 'IN_PROGRESS';
  const f = await load(T, (c) => (c.path === '/IG/media' ? { id: 'k1' } : c.path === '/k1' ? { status_code: st } : c.path === '/IG/media_publish' ? { id: 'm9' } : { permalink: 'https://ig/p' }));
  await f.tick(); assert.equal(T.publish_jobs[0].status, 'publicando'); assert.ok(!f.posts().includes('/IG/media_publish'));
  st = 'FINISHED'; await f.tick(); await f.tick();
  assert.deepEqual(f.posts(), ['/IG/media', '/IG/media_publish']);
  assert.deepEqual([f.calls[0].p.media_type, f.calls[0].p.video_url, f.calls[0].p.caption, f.calls[0].p.access_token], ['REELS', 'https://files/v.mp4', 'Hola\n#ute', 'page-token']);
  const j = T.publish_jobs[0]; assert.deepEqual([j.status, j.external_id, j.permalink], ['publicado', 'm9', 'https://ig/p']);
  assert.deepEqual([T.posts[0].dedupe_key, T.posts[0].creator_id, T.posts[0].topic, T.content_plan[0].status, T.content_plan[0].post_id], ['instagram|m9', 'c1', 'Eventos', 'publicado', 'ig_m9']);
});

test('Instagram: carrusel conserva el orden', async () => {
  const T = base('instagram', 'carrusel', [jpg('1.jpg'), jpg('2.jpg')]); let n = 0;
  const f = await load(T, (c) => (c.path === '/IG/media' ? { id: `k${++n}` } : c.path === '/IG/media_publish' ? { id: 'm' } : { status_code: 'FINISHED' }));
  await f.tick(); const mk = f.calls.filter((c) => c.path === '/IG/media');
  assert.deepEqual(mk.map((c) => c.p.image_url || c.p.children), ['https://files/1.jpg', 'https://files/2.jpg', 'k1,k2']); assert.equal(T.publish_jobs[0].status, 'publicado');
});

test('Instagram: si se corta al publicar, pregunta antes de repetir', async () => {
  const T = base('instagram', 'imagen', [jpg('a.jpg')]); let st = 'FINISHED';
  const f = await load(T, (c) => { if (c.path === '/IG/media') return { id: 'k' }; if (c.path === '/IG/media_publish') { st = 'PUBLISHED'; return new Error('corte'); } return { status_code: st }; });
  await f.tick(); assert.equal(T.publish_jobs[0].status, 'publicando'); await f.tick();
  assert.equal(T.publish_jobs[0].status, 'publicado'); assert.equal(f.posts().filter((p) => p === '/IG/media_publish').length, 1);
});

test('Facebook: si se corta al publicar, no repite y pide revisar', async () => {
  const T = base('facebook', 'imagen', [jpg('a.jpg')]);
  const f = await load(T, (c) => (c.path === '/P/photos' ? { id: 'f1' } : new Error('corte')));
  await f.tick(); await f.tick(); assert.equal(T.publish_jobs[0].status, 'revisar'); assert.deepEqual(f.posts(), ['/P/photos', '/P/feed']);
  assert.equal(f.calls[0].p.published, 'false'); assert.equal(T.content_plan[0].status, 'aprobado');
});

test('Facebook: carrusel y rechazo claro de Meta', async () => {
  let T = base('facebook', 'carrusel', [jpg('1.jpg'), jpg('2.jpg')]); let n = 0;
  let f = await load(T, (c) => (c.path === '/P/photos' ? { id: `f${++n}` } : c.path === '/P/feed' ? { id: 'P_7' } : { permalink_url: 'https://fb/7' }));
  await f.tick(); const feed = f.calls.find((c) => c.path === '/P/feed').p;
  assert.deepEqual([feed.message, feed['attached_media[0]'], feed['attached_media[1]']], ['Hola\n#ute', '{"media_fbid":"f1"}', '{"media_fbid":"f2"}']); assert.equal(T.posts[0].id, 'fb_P_7');
  T = base('facebook', 'imagen', [jpg('1.jpg')]); f = await load(T, (c) => (c.path === '/P/photos' ? { id: 'f' } : { error: { message: 'Sin permiso', code: 200 } }));
  await f.tick(); assert.deepEqual([T.publish_jobs[0].status, T.publish_jobs[0].last_error], ['error', 'Sin permiso']);
});

test('Facebook: reel sube el archivo, publica una vez y espera la confirmación', async () => {
  const T = base('facebook', 'reel', [mp4]); let done = false;
  const f = await load(T, (c) => { if (c.host === 'rupload.facebook.com') return { success: true }; if (c.m === 'POST') return c.p.upload_phase === 'start' ? { video_id: 'V' } : { success: true };
    return c.p.fields === 'status' ? { status: { video_status: 'processing', publishing_phase: { status: done ? 'complete' : 'in_progress' } } } : { permalink_url: '/reel/V' }; });
  await f.tick(); await f.tick(); assert.equal(T.publish_jobs[0].status, 'publicando'); done = true; await f.tick();
  assert.deepEqual([T.publish_jobs[0].status, T.publish_jobs[0].permalink], ['publicado', 'https://www.facebook.com/reel/V']);
  const up = f.calls.find((c) => c.host === 'rupload.facebook.com'); assert.deepEqual([up.h.Authorization, up.h.file_size], ['OAuth page-token', '5']);
  assert.equal(f.calls.filter((c) => c.p.upload_phase === 'finish').length, 1);
});

test('Facebook: historia de imagen y de video, sin texto y una sola vez', async () => {
  let T = base('facebook', 'historia', [jpg('a.jpg')]);
  let f = await load(T, (c) => (c.path === '/P/photos' ? { id: 'f1' } : c.path === '/P/photo_stories' ? { success: true, post_id: 77 } : new Error('sin enlace')));
  await f.tick(); await f.tick(); assert.deepEqual(f.posts(), ['/P/photos', '/P/photo_stories']); assert.deepEqual([T.publish_jobs[0].status, T.posts[0].id, T.posts[0].format], ['publicado', 'fb_77', 'historia']);
  const st = f.calls.find((c) => c.path === '/P/photo_stories').p; assert.equal(st.photo_id, 'f1'); assert.equal(st.message, undefined); assert.equal(f.calls[0].p.published, 'false');
  T = base('facebook', 'historia', [jpg('a.jpg')]); f = await load(T, (c) => (c.path === '/P/photos' ? { id: 'f1' } : new Error('corte')));
  await f.tick(); await f.tick(); assert.equal(T.publish_jobs[0].status, 'revisar'); assert.deepEqual(f.posts(), ['/P/photos', '/P/photo_stories']);
  T = base('facebook', 'historia', [mp4]);
  f = await load(T, (c) => { if (c.host === 'rupload.facebook.com') return { success: true }; if (c.m === 'POST') return c.p.upload_phase === 'start' ? { video_id: 'V' } : { success: true, post_id: 9 };
    return c.p.fields === 'status' ? { status: { video_status: 'ready', publishing_phase: { status: 'complete' } } } : {}; });
  await f.tick(); await f.tick(); assert.equal(T.publish_jobs[0].status, 'publicado');
  assert.equal(f.calls.some((c) => c.path === '/P/video_reels'), false); const fin = f.calls.filter((c) => c.p.upload_phase === 'finish'); assert.equal(fin.length, 1); assert.deepEqual([fin[0].path, fin[0].p.description], ['/P/video_stories', undefined]);
});

test('límite temporal: reintenta hasta 5 veces y luego lo informa; sin token no publica', async () => {
  let T = base('instagram', 'imagen', [jpg('a.jpg')]); let f = await load(T, () => ({ error: { message: 'límite', code: 4 } }));
  for (let i = 0; i < 8; i++) await f.tick(); assert.equal(T.publish_jobs[0].status, 'error'); assert.equal(f.calls.length, 5);
  T = base('instagram', 'imagen', [jpg('a.jpg')]); f = await load(T, () => assert.fail(), { META_PUBLISH_TOKEN: undefined }); await f.tick(); assert.match(T.publish_jobs[0].last_error, /META_PUBLISH_TOKEN/);
});

test('revisar conexión informa permisos faltantes y no publica', async () => {
  const T = { ...base('instagram', 'imagen', [jpg('a.jpg')]) }; const f = await load(T, () => ({ data: [{ permission: 'instagram_basic', status: 'granted' }] }));
  const r = await (await f.tick('cr', { mode: 'check' })).json(); assert.ok(r.missing.includes('instagram_content_publish')); assert.equal(r.accounts[0].ok, true); assert.deepEqual(f.posts(), []); assert.equal(T.publish_jobs[0].status, 'programado');
});

test('limpieza: a los 7 días borra solo lo que ninguna otra pieza necesita', async () => {
  const T = base('instagram', 'imagen', [jpg('a.jpg')], { status: 'publicado', published_at: '2026-01-01' }); T.content_plan[0].status = 'publicado'; T.content_plan.push({ id: 'otra', status: 'aprobado', media: [jpg('a.jpg')] });
  const f = await load(T, () => assert.fail()); await f.tick(); assert.equal(T.removed, undefined);
  T.content_plan[1].status = 'publicado'; await f.tick(); assert.deepEqual(T.removed, ['a.jpg']);
});

test('avisos antes de autorizar y anulación al cambiar la pieza', () => {
  const acc = { platform: 'instagram', api_enabled: true, external_id: '1' }; const now = new Date('2026-12-23T12:00:00-05:00');
  const r = { id: 'p', platform: 'instagram', account_id: 'a', status: 'aprobado', format: 'imagen', planned_date: '2026-12-23', planned_time: '12:10', copy: 'x', media: [{ ...jpg('a.jpg'), w: 1080, h: 1350 }] };
  assert.deepEqual(checkPiece(r, acc, now), { stop: [], warn: [] });
  assert.equal(checkPiece({ ...r, planned_time: '11:59' }, acc, now).stop.length, 1);
  assert.equal(checkPiece({ ...r, status: 'idea' }, acc, now).stop.length, 1); assert.equal(checkPiece({ ...r, format: 'reel' }, acc, now).stop.length, 1);
  assert.equal(checkPiece({ ...r, media: [{ ...jpg('a.jpg'), w: 1080, h: 1920 }] }, acc, now).warn.length, 1);
  const j = { id: 'j1', plan_id: 'p', status: 'programado', approved_at: '2', caption: 'x', planned_key: '2026-12-23 12:10', format: 'imagen', account_id: 'a', media: [jpg('a.jpg')] };
  assert.equal(liveJob([{ ...j, id: 'j0', approved_at: '1', status: 'error' }, j], r).id, 'j1'); assert.equal(liveJob([j], { ...r, copy: 'y' }), null); assert.equal(jobOf([j], 'p').id, 'j1');
});

test('pieza programada que cambia: se reconoce y se explica qué cambió', () => {
  const j = { id: 'j', plan_id: 'p', status: 'programado', approved_at: '1', caption: 'x', planned_key: '2027-01-10 18:00', format: 'imagen', account_id: 'a', media: [jpg('a.jpg')] };
  const r = { id: 'p', planned_date: '2027-01-10', planned_time: '18:00', copy: 'x', format: 'imagen', account_id: 'a', media: [jpg('a.jpg')] };
  assert.equal(staleJob([j], r), null); assert.deepEqual(changesSince(j, r), []);
  const moved = { ...r, planned_date: '2027-01-12', copy: 'y' };
  assert.equal(staleJob([j], moved), j); assert.deepEqual(changesSince(j, moved), [['Fecha y hora', '2027-01-10 18:00', '2027-01-12 18:00'], ['Texto', 'x', 'y']]);
  assert.ok(staleJob([{ ...j, status: 'cancelado', last_error: 'La pieza cambió después de autorizarla' }], r), 'también si se deshizo el cambio: la base ya la detuvo');
  assert.equal(staleJob([{ ...j, status: 'cancelado', last_error: 'Cancelada por el administrador' }], moved), null);
});

test('otras redes: empareja por historial o facultad y no adivina', () => {
  const A = [{ id: 'ig', platform: 'instagram', unit_id: 'u' }, { id: 'fb', platform: 'facebook', unit_id: 'u' }, { id: 't1', platform: 'tiktok', unit_id: null }, { id: 't2', platform: 'tiktok', unit_id: null }];
  assert.equal(pairAccount(A, [], A[0], 'facebook'), 'fb');
  assert.equal(pairAccount(A, [], A[0], 'tiktok'), null); // sin facultad ni historial: elige la persona
  const plan = [{ multi_id: 'm', account_id: 'ig' }, { multi_id: 'm', account_id: 't2' }];
  assert.equal(pairAccount(A, plan, A[0], 'tiktok'), 't2');
  assert.equal(pairAccount(A, [...plan, { multi_id: 'n', account_id: 'ig' }, { multi_id: 'n', account_id: 't1' }], A[0], 'tiktok'), null); // empate
  assert.equal(pairAccount(A, [], A[2], 'instagram'), null);
  assert.deepEqual(missingPlatforms(A, [{ platform: 'instagram', format: 'reel' }]), ['facebook', 'tiktok']);
  assert.deepEqual(missingPlatforms(A, [{ platform: 'instagram', format: 'historia' }]), ['facebook']);
});

test('TikTok: la marca de programada deja de valer si la pieza cambia', () => {
  const r = { id: 'p', planned_date: '2026-12-26', planned_time: '18:00', copy: 'Hola', media: [{ path: 'a.mp4' }] };
  assert.equal(tiktokState([], r), 'pendiente');
  const ev = [{ plan_id: 'p', note: tiktokNote(r), at: '1' }, { plan_id: 'p', note: 'Un comentario', at: '2' }];
  assert.equal(tiktokState(ev, r), 'lista');
  assert.equal(tiktokState(ev, { ...r, sort_order: 4, title: 'Otro' }), 'lista'); // no afecta a lo que está en TikTok
  for (const c of [{ copy: 'Chao' }, { planned_time: '19:00' }, { planned_date: '2026-12-27' }, { media: [{ path: 'b.mp4' }] }]) assert.equal(tiktokState(ev, { ...r, ...c }), 'cambio');
  assert.equal(tiktokState(ev, { ...r, id: 'q' }), 'pendiente');
});

test('lo que falta para publicar: archivo, copy y hora según el tipo de post', () => {
  const now = new Date('2027-01-10T12:00:00Z'); const ig = { platform: 'instagram', api_enabled: true, external_id: '1' }, fb = { ...ig, platform: 'facebook' };
  const r = { platform: 'instagram', format: 'imagen', status: 'idea', planned_date: '2027-01-15', planned_time: '', copy: '', media: [] };
  const falta = (x, a = ig) => needList(x, a, now).filter(([, ok]) => !ok).map(([k]) => k);
  assert.deepEqual(falta(r), ['Arte o video', 'Copy', 'Fecha y hora']);
  const img = { path: 'a.jpg', type: 'image/jpeg', w: 1080, h: 1350 }, vid = { path: 'v.mp4', type: 'video/mp4', w: 1080, h: 1920, dur: 20 };
  const ok = { ...r, planned_time: '18:00', copy: 'Hola', media: [img] };
  assert.deepEqual(falta(ok), []); assert.deepEqual(falta({ ...ok, format: 'reel' }), ['Arte o video']); assert.deepEqual(falta({ ...ok, format: 'carrusel' }), ['Archivos']);
  assert.deepEqual(falta({ ...ok, format: 'historia', copy: '' }), []); assert.deepEqual(falta({ ...ok, format: 'historia', copy: '' }, fb), []);
  assert.deepEqual(falta({ ...ok, format: 'historia', media: [{ ...vid, dur: 61 }] }, fb), ['Arte o video']);
  assert.deepEqual(falta({ ...ok, planned_date: '2027-01-01' }), ['Fecha y hora']); assert.deepEqual(falta(ok, null), ['Cuenta']);
  const warn = (x, a) => checkPiece({ ...x, status: 'aprobado' }, a, now).warn.join(' ');
  assert.match(warn({ ...ok, copy: 'Reel donde los estudiantes cuentan' }, ig), /descripción de la idea/); assert.equal(warn({ ...ok, copy: 'Reels, carruseles y más' }, ig), '');
  const reel = { ...ok, format: 'reel', media: [vid] }; assert.equal(warn(reel, fb), '');
  assert.match(warn({ ...reel, media: [{ ...vid, w: 480, h: 854 }] }, fb), /540/); assert.match(warn({ ...reel, media: [{ ...vid, w: 1920, h: 1080 }] }, ig), /vertical/);
  assert.match(checkPiece({ ...ok, status: 'aprobado', copy: '@a '.repeat(21) }, ig, now).stop.join(), /20 menciones/);
});

test('el copy llega a Meta tal cual, con espacios y saltos de línea', async () => {
  const caption = '¿Lista?  Dos espacios\n\n\nTercera línea 👩‍🍳\n   con sangría\n\n#UTE & más 100%+'; const old = globalThis.fetch; const sent = [];
  globalThis.fetch = async (url, init) => { if (init?.body) { const b = new URLSearchParams(init.body.toString()); if (b.has('caption')) sent.push(b.get('caption')); if (b.has('message')) sent.push(b.get('message')); } return new Response(JSON.stringify({ id: '9', status_code: 'FINISHED' })); };
  try {
    const { advance } = await import('../supabase/functions/_shared/publish.ts'); const c = { page: '1', token: 't', graph: 'https://g', upload: 'https://u', url: async () => 'https://x/a.jpg', save: async () => {} };
    for (const platform of ['instagram', 'facebook']) await advance({ id: 'j', platform, format: 'imagen', caption, media: [{ path: 'a.jpg', type: 'image/jpeg' }], step: {} }, c);
  } finally { globalThis.fetch = old; }
  assert.deepEqual(sent, [caption, caption]);
});

test('el reloj ofrece cualquier minuto desde 5 minutos en adelante, en hora de Ecuador', () => {
  const now = new Date('2027-01-10T21:47:20Z'); // 16:47:20 en Ecuador
  assert.deepEqual(firstSlot(now), { date: '2027-01-10', h: 16, m: 53 }); assert.deepEqual(slots('2027-01-10', '16', now).minutes, ['53', '54', '55', '56', '57', '58', '59']);
  assert.equal(slots('2027-01-10', '17', now).minutes.length, 60); assert.equal(slots('2027-01-10', null, now).hours[0], '16');
  assert.deepEqual(slots('2027-01-09', null, now), { hours: [], minutes: [] }); assert.equal(slots('2027-01-11', '00', now).hours.length, 24);
  assert.equal(slots('2027-01-10', null, new Date('2027-01-10T21:56:00Z')).hours[0], '17'); assert.equal(firstSlot(new Date('2027-01-11T04:56:00Z')).date, '2027-01-11');
  const r = { platform: 'instagram', format: 'imagen', status: 'aprobado', planned_date: '2027-01-10', planned_time: '16:53', copy: 'x', media: [{ path: 'a', type: 'image/jpeg' }] }; const acc = { platform: 'instagram', api_enabled: true, external_id: '1' };
  assert.deepEqual(checkPiece(r, acc, now).stop, []); assert.deepEqual(checkPiece(r, acc, new Date('2027-01-10T21:50:30Z')).stop, []); // lo que tarde en confirmar
  assert.match(checkPiece(r, acc, new Date('2027-01-10T21:51:30Z')).stop.join(), /5 minutos/); assert.match(checkPiece(r, acc, new Date('2027-01-10T21:54:00Z')).stop.join(), /ya pasaron/);
});

test('calendario: una pieza se ve programada según sus cuentas', () => {
  const r = { id: 'p', planned_date: '2027-01-10', planned_time: '18:00', copy: '', format: 'historia', account_id: 'a', platform: 'instagram', media: [jpg('a.jpg')] }, fb = { ...r, id: 'q', account_id: 'b', platform: 'facebook' };
  const j = { id: 'j', plan_id: 'p', status: 'programado', approved_at: '1', caption: '', planned_key: '2027-01-10 18:00', format: 'historia', account_id: 'a', media: [jpg('a.jpg')] };
  assert.deepEqual(scheduledOf([j], [r]), { on: 1, total: 1 }); assert.deepEqual(scheduledOf([j], [r, fb, { ...r, id: 't', platform: 'tiktok' }]), { on: 1, total: 2 });
  assert.equal(scheduledOf([{ ...j, status: 'cancelado' }], [r]), null); assert.equal(scheduledOf([j], [{ ...r, planned_time: '19:00' }]), null);
});

test('versión nueva: solo avisa si algún archivo en uso cambió', async () => {
  const base = new Map([['a.js', '1'], ['b.js', '2']]); assert.equal(await changed(base, async (u) => base.get(u)), false);
  assert.equal(await changed(base, async (u) => (u === 'b.js' ? '3' : '1')), true); await assert.rejects(changed(base, async () => { throw new Error('sin red'); }));
});

test('la canción llega a Instagram solo en los reels, con el volumen elegido', async (t) => {
  const { advance, searchAudio } = await import('../supabase/functions/_shared/publish.ts'); const sent = []; let last = '';
  t.mock.method(globalThis, 'fetch', async (url, init) => { last = String(url); if (init?.body) sent.push(new URLSearchParams(init.body.toString())); return new Response(JSON.stringify(last.includes('/ig_audio') ? { audio: [{ audio_id: 77, title: 'Sol', display_artist: 'A', duration_in_ms: 61000, download_url: 'https://x/a.mp3', cover_artwork_thumbnail_uri: null }, { title: 'sin id' }] } : { id: '9', status_code: 'IN_PROGRESS' })); });
  const c = { page: '1', token: 't', graph: 'https://g', upload: 'https://u', url: async () => 'https://x/a', save: async () => {} }; const audio = { id: '77', title: 'Sol', mode: 'fondo' }; const v = [{ path: 'a.mp4', type: 'video/mp4' }];
  await advance({ id: 'j', platform: 'instagram', format: 'reel', caption: 'Hola', media: v, step: {}, audio }, c); assert.deepEqual(JSON.parse(sent[0].get('audio_configuration')), { audio_id: '77', audio_volume: 25, video_volume: 100 });
  await advance({ id: 'j', platform: 'instagram', format: 'historia', caption: '', media: v, step: {}, audio }, c); assert.equal(sent[1].has('audio_configuration'), false);
  await advance({ id: 'j', platform: 'instagram', format: 'reel', caption: '', media: v, step: {} }, c); assert.equal(sent[2].has('audio_configuration'), false);
  assert.deepEqual(await searchAudio(c, 'sol'), [{ id: '77', title: 'Sol', artist: 'A', ms: 61000, preview: 'https://x/a.mp3', cover: null }]); assert.match(last, /audio_type=music&user_id=1&search_query=sol/);
});

test('cambiar la canción detiene lo programado; en Facebook no cuenta', () => {
  const r = { id: 'p', account_id: 'a', platform: 'instagram', format: 'reel', copy: 'x', media: [], planned_date: '2027-01-15', planned_time: '18:00', audio: { id: '7', title: 'Sol', mode: 'principal' } };
  const j = { id: 'j', plan_id: 'p', account_id: 'a', format: 'reel', caption: 'x', media: [], planned_key: '2027-01-15 18:00', status: 'programado', approved_at: '1', audio: r.audio };
  assert.ok(liveJob([j], r)); assert.equal(liveJob([j], { ...r, audio: { ...r.audio, id: '8' } }), null); assert.equal(liveJob([j], { ...r, audio: null }), null);
  assert.deepEqual(changesSince(j, { ...r, audio: null }), [['Música', 'Sol (principal)', '(sin canción)']]);
  const { audio, ...old } = j; assert.ok(liveJob([old], { ...r, platform: 'facebook' })); assert.ok(liveJob([old], { ...r, audio: undefined })); // sin instalar la música, nada cambia
});
