// =====================================================================
// tiktok-auth · Recibe la autorización de cada cuenta de TikTok (redirect URI de la app),
// guarda su token SOLO en el servidor y deja la cuenta conectada en ARTI.
// Se repite una vez por cuenta: cada una tiene su propio token.
// Para empezar se abre  .../tiktok-auth/?conectar=<TIKTOK_STATE>  con la sesión de la cuenta que se quiere conectar.
// Secretos: TIKTOK_REDIRECT_URI, TIKTOK_STATE y las claves de la app:
//   TikTok for Developers (Sandbox o aprobada): TIKTOK_CLIENT_KEY, TIKTOK_CLIENT_SECRET
//   API for Business (aprobada):                TIKTOK_APP_ID, TIKTOK_APP_SECRET
// El parámetro state evita que un tercero conecte su propia cuenta.
// Se despliega SIN verificación de JWT: quien llama es TikTok, no un usuario de ARTI.
// =====================================================================
import { admin } from '../_shared/common.ts';
import { API, DISPLAY_SCOPES, credId, display, displayToken, matchAccount, tt, userFromUrl } from '../_shared/tiktok.ts';

// Texto simple: Supabase no muestra HTML desde sus funciones, y así ningún dato externo se interpreta como código.
const page = (msg: string, ok = true) => new Response(`${ok ? 'LISTO' : 'NO SE PUDO AUTORIZAR'}\n\n${msg}`, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

Deno.serve(async (req) => {
  try {
    const u = new URL(req.url); const env = (k: string) => Deno.env.get(k);
    const q = (k: string) => u.searchParams.get(k);
    const lack = (...ks: string[]) => { const m = ks.filter((k) => !env(k)); return m.length ? page(`Faltan estos secretos en Supabase: ${m.join(', ')}.`, false) : null; };
    const base = lack('TIKTOK_REDIRECT_URI', 'TIKTOK_STATE'); if (base) return base;
    if (q('conectar')) {
      if (q('conectar') !== env('TIKTOK_STATE')) return page('El enlace no es válido. Después de "conectar=" va el valor guardado en TIKTOK_STATE.', false);
      const no = lack('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'); if (no) return no;
      const go = new URL('https://www.tiktok.com/v2/auth/authorize/');
      for (const [k, v] of Object.entries({ client_key: env('TIKTOK_CLIENT_KEY')!, scope: DISPLAY_SCOPES, response_type: 'code', redirect_uri: env('TIKTOK_REDIRECT_URI')!, state: env('TIKTOK_STATE')!, disable_auto_auth: '1' })) go.searchParams.set(k, v);
      return new Response(null, { status: 302, headers: { Location: go.href } });
    }
    if (q('state') !== env('TIKTOK_STATE')) return page('El parámetro state no coincide. Vuelva a empezar desde el enlace de conexión.', false);
    if (q('error')) return page(`TikTok respondió: ${q('error_description') || q('error')}. Si la app está en Sandbox, revise que esta cuenta esté agregada en Target users.`, false);
    // La API for Business devuelve "auth_code"; TikTok for Developers devuelve solo "code".
    const biz = q('auth_code') || (env('TIKTOK_CLIENT_KEY') ? null : q('code')); const code = biz || q('code');
    if (!code) return page('TikTok no envió el código de autorización. Vuelva a abrir el enlace y acepte los permisos.', false);
    if (!biz) {
      const no = lack('TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'); if (no) return no;
      const d = await displayToken({ client_key: env('TIKTOK_CLIENT_KEY')!, client_secret: env('TIKTOK_CLIENT_SECRET')!, code, grant_type: 'authorization_code', redirect_uri: env('TIKTOK_REDIRECT_URI')! });
      if (!String(d.scope || '').split(',').includes('video.list')) return page('Falta el permiso para ver los videos. Vuelva a abrir el enlace y deje activados todos los permisos.', false);
      let name: string | null = null;
      try { name = (await display('user/info/', d.access_token, ['open_id', 'username'])).user?.username || null; } catch { /* se busca en el enlace de un video */ }
      if (!name) try { name = userFromUrl((await display('video/list/', d.access_token, ['id', 'share_url'], { max_count: 1 })).videos?.[0]?.share_url); } catch { /* se conecta igual */ }
      return await connect({ ...d, refresh_token_expires_in: d.refresh_expires_in }, name, 'display');
    }
    const no = lack('TIKTOK_APP_ID', 'TIKTOK_APP_SECRET'); if (no) return no;
    const r = await fetch(`${API}/tt_user/oauth2/token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: env('TIKTOK_APP_ID'), client_secret: env('TIKTOK_APP_SECRET'), grant_type: 'authorization_code', auth_code: code, redirect_uri: env('TIKTOK_REDIRECT_URI') }) });
    const b = await r.json();
    if (b.code !== 0) return page(`TikTok respondió: ${b.message}`, false);
    const d = b.data;
    let username: string | null = null;
    try { username = (await tt('business/get/', d.access_token, { business_id: d.open_id, fields: ['username', 'display_name'] })).username || null; } catch { /* se conecta igual; el nombre se corrige en Configuración */ }
    return await connect(d, username, 'business');
  } catch (e) { return page((e as Error).message, false); }
});

/** Guarda el permiso en el servidor y conecta (o crea) la cuenta en ARTI. */
async function connect(d: any, username: string | null, api: 'display' | 'business') {
  const db = admin(); const now = Date.now();
  const { error } = await db.from('integration_credentials').upsert({ id: credId(d.open_id), access_token: d.access_token, refresh_token: d.refresh_token,
    expires_at: new Date(now + (d.expires_in || 86400) * 1000).toISOString(),
    meta: { api, username, scope: d.scope || null, refresh_expires_at: d.refresh_token_expires_in ? new Date(now + d.refresh_token_expires_in * 1000).toISOString() : null }, updated_at: new Date(now).toISOString() });
  if (error) return page(`No se pudo guardar el permiso: ${error.message}`, false);
  const { data: accounts, error: e1 } = await db.from('social_accounts').select('id,handle,external_id').eq('platform', 'tiktok');
  if (e1) return page(`El permiso quedó guardado, pero no se pudo leer la lista de cuentas: ${e1.message}`, false);
  const acc = matchAccount(accounts || [], d.open_id, username);
  const res = acc ? await db.from('social_accounts').update({ external_id: d.open_id, api_enabled: true }).eq('id', acc.id)
    : await db.from('social_accounts').insert({ id: `acc_tt_${crypto.randomUUID().slice(0, 8)}`, platform: 'tiktok', handle: username || `tiktok_${String(d.open_id).slice(-6)}`, owner_type: 'institucional', external_id: d.open_id, api_enabled: true, source: 'manual' });
  if (res.error) return page(`El permiso quedó guardado, pero no se pudo conectar la cuenta en ARTI: ${res.error.message}`, false);
  return page(`${username ? '@' + username : 'La cuenta'} quedó conectada${acc ? '' : ' y se creó en ARTI: asígnele su facultad en Configuración > Cuentas'}.\nPara traer los datos ya: Configuración > Integraciones API > TikTok > Sincronizar ahora.`);
}
