// =====================================================================
// user-admin · Un administrador le pone una clave temporal a un creador o analista, sin depender del correo.
//   {"user_id":"…","password":"…"} → cambia la clave y pide crear una propia al entrar.
// Existe porque el filtro de Microsoft abre los enlaces de "Olvidé mi clave" antes que la persona y los deja vencidos.
// Solo administradores con sesión; nunca cambia la clave de otro administrador. No guarda ni registra la clave.
// Se despliega SIN verificación de JWT: hace su propio control.
// =====================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY'))!, { auth: { persistSession: false } });
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: { user } } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!user) return json({ error: 'No autorizado.' }, 401);
    const { data: me } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
    if (me?.role !== 'admin') return json({ error: 'Solo un administrador puede cambiar claves.' }, 403);

    const body = await req.json().catch(() => ({}));
    const id = String(body.user_id || ''), password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 8) return json({ error: 'La clave debe tener al menos 8 caracteres.' }, 400);
    const { data: who } = await db.from('profiles').select('role').eq('id', id).maybeSingle();
    if (!who) return json({ error: 'Ese usuario no existe.' }, 404);
    if (who.role === 'admin') return json({ error: 'La clave de un administrador solo la cambia esa persona.' }, 403);

    const { error } = await db.auth.admin.updateUserById(id, { password, user_metadata: { must_change_password: true } });
    if (error) return json({ error: error.message }, 400);
    return json({ ok: true });
  } catch (e) {
    console.error('user-admin', (e as Error).message);
    return json({ error: 'No se pudo cambiar la clave.' }, 500);
  }
});
