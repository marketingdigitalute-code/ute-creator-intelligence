// =====================================================================
// tiktok-auth · Recibe la autorización de la cuenta Business de TikTok
// (redirect URI de la app) y guarda los tokens SOLO en el servidor.
// Secretos: TIKTOK_APP_ID, TIKTOK_APP_SECRET, TIKTOK_REDIRECT_URI, TIKTOK_STATE
// El parámetro state evita que un tercero inyecte su propia cuenta.
// =====================================================================
import { admin } from '../_shared/common.ts';

const html = (msg: string, ok = true) => new Response(`<!doctype html><meta charset="utf-8"><title>TikTok</title><body style="font:16px system-ui;padding:40px;background:#FAF9F6;color:#292929"><h2 style="color:${ok ? '#2F7D5B' : '#B3412E'}">${ok ? 'Cuenta autorizada' : 'No se pudo autorizar'}</h2><p>${msg}</p></body>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const code = u.searchParams.get('code') || u.searchParams.get('auth_code');
  if (u.searchParams.get('state') !== Deno.env.get('TIKTOK_STATE')) return html('El parámetro state no coincide. Inicie la autorización desde el enlace oficial.', false);
  if (!code) return html('TikTok no envió el código de autorización.', false);
  const r = await fetch('https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('TIKTOK_APP_ID'), client_secret: Deno.env.get('TIKTOK_APP_SECRET'), grant_type: 'authorization_code', auth_code: code, redirect_uri: Deno.env.get('TIKTOK_REDIRECT_URI') }) });
  const b = await r.json();
  if (b.code !== 0) return html(`TikTok respondió: ${b.message}`, false);
  const d = b.data; const db = admin();
  const { data: prev } = await db.from('integration_credentials').select('meta').eq('id', 'tiktok_business').single();
  const ids = new Set([...(prev?.meta?.business_ids || []), d.open_id].filter(Boolean));
  await db.from('integration_credentials').upsert({ id: 'tiktok_business', access_token: d.access_token, refresh_token: d.refresh_token, expires_at: new Date(Date.now() + (d.expires_in || 86400) * 1000).toISOString(), meta: { business_ids: [...ids] }, updated_at: new Date().toISOString() });
  return html(`Listo. El identificador de la cuenta (open_id) es <b>${d.open_id}</b>. Cópielo en Configuración &gt; Cuentas &gt; Editar, campo "ID externo", y active "Sincronizar por API".`);
});
