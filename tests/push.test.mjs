import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { bundle } from '../supabase/dashboard/build.mjs';
import { b64, encrypt, messages, newKeys, push, vapid } from '../supabase/functions/_shared/webpush.ts';

const at = (p) => new URL(`../${p}`, import.meta.url);
const hk = (salt, ikm, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, salt, info, n));
const phone = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/x', p256dh: b64(e.getPublicKey()), auth: b64(auth) } }; };

test('el archivo de avisos para pegar en Supabase está al día', () => assert.equal(readFileSync(at('supabase/dashboard/push-notify.ts'), 'utf8'), bundle('push-notify')));

test('solo el celular que activó los avisos puede leer el mensaje (RFC 8291)', async () => {
  const { e, auth, sub } = phone(); const c = Buffer.from(await encrypt('Hora de publicar ñ', sub));
  const salt = c.subarray(0, 16), pub = c.subarray(21, 86), body = c.subarray(86); assert.equal(c[20], 65);
  const ikm = hk(auth, e.computeSecret(pub), Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), pub]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hk(salt, ikm, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(body.subarray(-16));
  assert.equal(Buffer.concat([d.update(body.subarray(0, -16)), d.final()]).toString(), 'Hora de publicar ñ\x02');
});

test('la firma del servidor es válida y solo sirve para ese servicio', async () => {
  const k = await newKeys(); const [, t] = (await vapid('https://web.push.apple.com/abc', k, 'https://arti/')).match(/t=([^,]+), k=/); const [h, p, s] = t.split('.');
  const pk = await crypto.subtle.importKey('raw', Buffer.from(k.public_key, 'base64url'), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, Buffer.from(s, 'base64url'), Buffer.from(`${h}.${p}`)));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://web.push.apple.com');
});

test('distingue entre celular desinstalado y falla del servicio', async (t) => {
  const { sub } = phone(); const k = await newKeys(); let st = 201; t.mock.method(globalThis, 'fetch', async () => new Response(st === 201 ? null : 'x', { status: st }));
  assert.equal(await push(sub, {}, k, 'https://arti/'), 'ok'); st = 410; assert.equal(await push(sub, {}, k, 'https://arti/'), 'gone'); st = 500; assert.match(await push(sub, {}, k, 'https://arti/'), /^500/);
});

test('la misma pieza en Instagram y Facebook llega como un solo aviso por celular', () => {
  const r = { multi_id: 'm', title: 'Feria', format: 'historia', endpoint: 'e' };
  const out = messages([{ ...r, plan_id: 'a', platform: 'instagram', handle: 'ute', sub_id: '1' }, { ...r, plan_id: 'b', platform: 'facebook', handle: 'UTE', sub_id: '1' }, { ...r, plan_id: 'a', platform: 'instagram', handle: 'ute', sub_id: '2' }]);
  assert.equal(out.length, 2); assert.deepEqual(out[0].plans, ['a', 'b']); assert.match(out[0].msg.body, /Instagram ute y Facebook UTE/); assert.equal(out[0].msg.id, 'a');
});

test('ARTI se puede instalar: los iconos y el inicio existen', () => {
  const m = JSON.parse(readFileSync(at('manifest.webmanifest'), 'utf8')); assert.equal(m.display, 'standalone');
  for (const i of m.icons) { const b = readFileSync(at(i.src)); assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, i.sizes); }
});
