// =====================================================================
// push-notify · Avisa al celular cuando llega la hora de una pieza que se publica a mano (con música de la red).
// La llama el programador cada minuto (supabase/push-notify.sql) solo si hay avisos que tocan. NO publica nada.
//   {"mode":"key"}  → clave pública para activar un celular (cualquier usuario con sesión)
//   {"mode":"test"} → aviso de prueba solo a los celulares de quien lo pide
// No necesita secretos nuevos: crea su par de claves la primera vez y lo guarda en push_keys.
// Se despliega SIN verificación de JWT: hace su propio control.
// =====================================================================
import { admin, authorize, cors, json } from '../_shared/common.ts';
import { messages, newKeys, push } from '../_shared/webpush.ts';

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
