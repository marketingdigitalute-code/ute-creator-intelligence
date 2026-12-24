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
