// =====================================================================
// tiktok-auth · Recibe la autorización de cada cuenta de TikTok (redirect URI de la app),
// guarda su token SOLO en el servidor y deja la cuenta conectada en ARTI.
// Se repite una vez por cuenta: cada una tiene su propio token.
// Secretos: TIKTOK_APP_ID, TIKTOK_APP_SECRET, TIKTOK_REDIRECT_URI, TIKTOK_STATE
// El parámetro state evita que un tercero conecte su propia cuenta.
// Se despliega SIN verificación de JWT: quien llama es TikTok, no un usuario de ARTI.
// =====================================================================
import { admin } from '../_shared/common.ts';
import { API, credId, matchAccount, tt } from '../_shared/tiktok.ts';

// Texto simple: Supabase no muestra HTML desde sus funciones, y así ningún dato externo se interpreta como código.
const page = (msg: string, ok = true) => new Response(`${ok ? 'LISTO' : 'NO SE PUDO AUTORIZAR'}\n\n${msg}`, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

Deno.serve(async (req) => {
  try {
    const u = new URL(req.url); const env = (k: string) => Deno.env.get(k);
    const missing = ['TIKTOK_APP_ID', 'TIKTOK_APP_SECRET', 'TIKTOK_REDIRECT_URI', 'TIKTOK_STATE'].filter((k) => !env(k));
    if (missing.length) return page(`Faltan estos secretos en Supabase: ${missing.join(', ')}.`, false);
    const code = u.searchParams.get('auth_code') || u.searchParams.get('code');
    if (u.searchParams.get('state') !== env('TIKTOK_STATE')) return page('El parámetro state no coincide. Abra el enlace de autorización con &state= y el valor guardado en TIKTOK_STATE.', false);
    if (!code) return page('TikTok no envió el código de autorización. Vuelva a abrir el enlace y acepte los permisos.', false);
    const r = await fetch(`${API}/tt_user/oauth2/token/`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: env('TIKTOK_APP_ID'), client_secret: env('TIKTOK_APP_SECRET'), grant_type: 'authorization_code', auth_code: code, redirect_uri: env('TIKTOK_REDIRECT_URI') }) });
    const b = await r.json();
    if (b.code !== 0) return page(`TikTok respondió: ${b.message}`, false);
    const d = b.data; const db = admin(); const now = Date.now();
    let username: string | null = null;
    try { username = (await tt('business/get/', d.access_token, { business_id: d.open_id, fields: ['username', 'display_name'] })).username || null; } catch { /* se conecta igual; el nombre se corrige en Configuración */ }
    const { error } = await db.from('integration_credentials').upsert({ id: credId(d.open_id), access_token: d.access_token, refresh_token: d.refresh_token,
      expires_at: new Date(now + (d.expires_in || 86400) * 1000).toISOString(),
      meta: { username, scope: d.scope || null, refresh_expires_at: d.refresh_token_expires_in ? new Date(now + d.refresh_token_expires_in * 1000).toISOString() : null }, updated_at: new Date(now).toISOString() });
    if (error) return page(`No se pudo guardar el permiso: ${error.message}`, false);
    const { data: accounts, error: e1 } = await db.from('social_accounts').select('id,handle,external_id').eq('platform', 'tiktok');
    if (e1) return page(`El permiso quedó guardado, pero no se pudo leer la lista de cuentas: ${e1.message}`, false);
    const acc = matchAccount(accounts || [], d.open_id, username);
    const res = acc ? await db.from('social_accounts').update({ external_id: d.open_id, api_enabled: true }).eq('id', acc.id)
      : await db.from('social_accounts').insert({ id: `acc_tt_${crypto.randomUUID().slice(0, 8)}`, platform: 'tiktok', handle: username || `tiktok_${String(d.open_id).slice(-6)}`, owner_type: 'institucional', external_id: d.open_id, api_enabled: true, source: 'manual' });
    if (res.error) return page(`El permiso quedó guardado, pero no se pudo conectar la cuenta en ARTI: ${res.error.message}`, false);
    return page(`${username ? '@' + username : 'La cuenta'} quedó conectada${acc ? '' : ' y se creó en ARTI: asígnele su facultad en Configuración > Cuentas'}.\nPara traer los datos ya: Configuración > Integraciones API > TikTok > Sincronizar ahora.`);
  } catch (e) { return page((e as Error).message, false); }
});
