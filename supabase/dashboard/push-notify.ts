// ARCHIVO GENERADO por supabase/dashboard/build.mjs: no editar aquí.
// Utilidades compartidas por los conectores (Deno / Supabase Edge Functions).
// Los tokens se leen de secretos del servidor o de la tabla integration_credentials,
// que no tiene políticas RLS: solo la service_role (este código) puede leerla.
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
 *  Devuelve true si intentó copiarla y false si no hacía falta (así las ya guardadas no gastan el cupo de cada corrida).
 *  Solo la primera vez por publicación; si falla, se deja la URL original y no se rompe la sincronización. */
export async function persistThumb(db: SupabaseClient, dedupeKey: string, src: string | null | undefined): Promise<boolean> {
  if (!src) return false;
  const { data: p } = await db.from('posts').select('id,thumbnail_url').eq('dedupe_key', dedupeKey).single();
  if (!p || String(p.thumbnail_url || '').includes('/storage/v1/object/public/thumbs/')) return false;
  try {
    const r = await fetch(src); if (!r.ok) return true;
    const type = r.headers.get('content-type') || 'image/jpeg'; const bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > 600_000) return true; // una miniatura no debería pesar más; se evita llenar el almacenamiento
    const path = `${p.id}.${type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg'}`;
    const up = await db.storage.from('thumbs').upload(path, bytes, { contentType: type, upsert: true, cacheControl: '31536000' });
    if (up.error) return true;
    const url = db.storage.from('thumbs').getPublicUrl(path).data.publicUrl;
    await db.from('posts').update({ thumbnail_url: url }).eq('id', p.id);
  } catch { /* se conserva la URL original */ }
  return true;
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

// Notificaciones web (RFC 8291, 8188 y 8292) con la criptografía del propio servidor, sin librerías.
const te = new TextEncoder();
export const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const cat = (...xs: Uint8Array[]) => { const out = new Uint8Array(xs.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of xs) { out.set(x, i); i += x.length; } return out; };
const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, len: number) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info } as any, await crypto.subtle.importKey('raw', ikm as any, 'HKDF', false, ['deriveBits']), len * 8));

export async function newKeys() {
  const k: any = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { public_key: b64(await crypto.subtle.exportKey('raw', k.publicKey) as ArrayBuffer), private_jwk: await crypto.subtle.exportKey('jwk', k.privateKey) };
}

/** Cifra el mensaje para un solo celular: nadie en el camino puede leerlo. */
export async function encrypt(text: string, sub: { p256dh: string; auth: string }) {
  const ua = unb64(sub.p256dh); const eph: any = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey) as ArrayBuffer);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua as any, { name: 'ECDH', namedCurve: 'P-256' }, false, []) } as any, eph.privateKey, 256));
  const ikm = await hkdf(unb64(sub.auth), shared, cat(te.encode('WebPush: info\0'), ua, pub), 32); const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16) as any, 'AES-GCM', false, ['encrypt']);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12) } as any, key, cat(te.encode(text), new Uint8Array([2])) as any));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, body);
}

export async function vapid(endpoint: string, keys: { public_key: string; private_jwk: any }, sub: string, now = Date.now()) {
  const head = `${b64(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))}.${b64(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub })))}`;
  const key = await crypto.subtle.importKey('jwk', keys.private_jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${head}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head)))}, k=${keys.public_key}`;
}

/** Envía a un celular. 'gone' = la persona quitó la app o el permiso. */
export async function push(sub: { endpoint: string; p256dh: string; auth: string }, msg: unknown, keys: any, contact: string): Promise<'ok' | 'gone' | string> {
  const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', headers: { Authorization: await vapid(sub.endpoint, keys, contact), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high' }, body: await encrypt(JSON.stringify(msg), sub) as any, signal: AbortSignal.timeout(15000) });
  const why = r.ok ? '' : (await r.text().catch(() => '')).slice(0, 200);
  return r.ok ? 'ok' : r.status === 404 || r.status === 410 ? 'gone' : `${r.status} ${why}`;
}

/** Un mensaje por pieza y celular: la misma pieza en Instagram y Facebook llega como un solo aviso. */
export function messages(rows: any[]) {
  const by = new Map<string, any>(); const NET: any = { instagram: 'Instagram', facebook: 'Facebook' };
  for (const r of rows) { const k = `${r.multi_id || r.plan_id}|${r.sub_id}`; const m = by.get(k) || { row: r, plans: [], nets: [] }; m.plans.push(r.plan_id); m.nets.push(`${NET[r.platform] || r.platform} ${r.handle || ''}`.trim()); by.set(k, m); }
  return [...by.values()].map((m) => ({ sub: m.row, plans: m.plans, msg: { title: `Hora de publicar: ${m.row.title}`.slice(0, 90), body: `${m.row.format === 'historia' ? 'Historia' : 'Post'} en ${[...new Set(m.nets)].join(' y ')}. Toque para poner la música y publicar.`, id: m.row.plan_id } }));
}

// =====================================================================
// push-notify · Avisa al celular cuando llega la hora de una pieza que se publica a mano (con música de la red).
// La llama el programador cada minuto (supabase/push-notify.sql) solo si hay avisos que tocan. NO publica nada.
//   {"mode":"key"}  → clave pública para activar un celular (cualquier usuario con sesión)
//   {"mode":"test"} → aviso de prueba solo a los celulares de quien lo pide
// No necesita secretos nuevos: crea su par de claves la primera vez y lo guarda en push_keys.
// Se despliega SIN verificación de JWT: hace su propio control.
// =====================================================================

const CONTACT = 'https://marketingdigitalute-code.github.io/ute-creator-intelligence/';

async function keysOf(db: any) {
  const get = async () => (await db.from('push_keys').select('*').eq('id', 1).maybeSingle()).data;
  let k = await get();
  if (!k) { await db.from('push_keys').upsert([{ id: 1, ...(await newKeys()) }], { onConflict: 'id', ignoreDuplicates: true }); k = await get(); } // si dos llegan a la vez, gana la primera
  if (!k) throw new Error('No se pudieron preparar las claves de avisos.');
  return k;
}
async function send(db: any, subs: any[], msg: (s: any) => unknown) {
  const keys = await keysOf(db);
  return await Promise.all(subs.map(async (s) => {
    let r: string; try { r = await push(s, msg(s), keys, CONTACT); } catch (e) { r = (e as Error).message; }
    if (r === 'gone') await db.from('push_subs').delete().eq('id', s.id); else if (r === 'ok') await db.from('push_subs').update({ last_ok_at: new Date().toISOString() }).eq('id', s.id);
    return r;
  }));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  try {
    const body = await req.json().catch(() => ({}));
    if (body.mode === 'key' || body.mode === 'test') {
      const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') || '').replace('Bearer ', ''));
      const { data: prof } = user ? await db.from('profiles').select('id').eq('id', user.id).maybeSingle() : { data: null };
      if (!prof) return json({ error: 'No autorizado' }, 401);
      if (body.mode === 'key') return json({ key: (await keysOf(db)).public_key });
      const { data: subs } = await db.from('push_subs').select('*').eq('user_id', prof.id);
      const out = await send(db, subs || [], () => ({ title: 'Avisos activados', body: 'Así le avisará ARTI cuando sea hora de publicar.' }));
      return json({ sent: out.filter((x) => x === 'ok').length, errors: out.filter((x) => x !== 'ok') });
    }
    await authorize(req, db);
    const { data: rows, error } = await db.rpc('claim_reminders');
    if (error) throw new Error(error.message);
    const ms = messages(rows || []);
    const out = await send(db, ms.map((m) => ({ ...m.sub, id: m.sub.sub_id, _m: m.msg })), (s) => s._m);
    const n = new Map<string, { ok: number; err: string }>();
    ms.forEach((m, i) => m.plans.forEach((p: string) => { const x = n.get(p) || { ok: 0, err: '' }; if (out[i] === 'ok') x.ok++; else x.err = out[i] === 'gone' ? 'El celular ya no tiene los avisos activados.' : out[i]; n.set(p, x); }));
    for (const [p, x] of n) await db.from('plan_reminders').update({ devices: x.ok, last_error: x.ok ? null : x.err.slice(0, 300) }).eq('plan_id', p);
    return json({ avisos: ms.length, enviados: out.filter((x) => x === 'ok').length });
  } catch (e) {
    if (e instanceof Response) return new Response(e.body, { status: e.status, headers: cors });
    return json({ error: (e as Error).message }, 500);
  }
});
