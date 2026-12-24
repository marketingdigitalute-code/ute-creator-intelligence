// =====================================================================
// auto-publish · Publica en Instagram y Facebook las piezas que el administrador autorizó, a su hora.
// La llama el programador cada minuto (supabase/auto-publish.sql). Solo toma lo que está en publish_jobs,
// donde únicamente un administrador puede escribir, y publica la copia exacta que se autorizó.
// Con {"mode":"audio"} busca canciones para un reel de Instagram; lo puede usar quien tiene permiso de automatizar en esa cuenta.
// Con {"mode":"check"} revisa token, permisos y cuentas SIN publicar nada (botón "Revisar conexión").
//
// Secretos: META_PUBLISH_TOKEN (token con permisos de publicación; es aparte del que lee métricas),
//           META_GRAPH_VERSION (opcional). CRON_SECRET no hace falta: usa el secreto interno de la base.
// Se despliega SIN verificación de JWT: hace su propio control (administrador o programador).
// =====================================================================
import { admin, authorize, cors, json, ecDateTime } from '../_shared/common.ts';
import { advance, call, MetaError, NoAnswer, PUBLISH_SCOPES, searchAudio } from '../_shared/publish.ts';

const V = Deno.env.get('META_GRAPH_VERSION') || 'v27.0';
const G = `https://graph.facebook.com/${V}`;
const MAX_TRIES = 5, MAX_WAIT_MIN = 60;

/** Página de Facebook con su token. Para Instagram, la página a la que está vinculada la cuenta. */
async function pages(token: string) {
  const out: any[] = []; let url = `${G}/me/accounts?${new URLSearchParams({ fields: 'id,name,access_token,tasks,instagram_business_account{id}', limit: '100', access_token: token })}`;
  while (url) { const r = await call(url); out.push(...(r.data || [])); url = r.paging?.next || ''; }
  return out;
}
const pageOf = (ps: any[], acc: any) => ps.find((p) => (acc.platform === 'facebook' ? p.id : p.instagram_business_account?.id) === acc.external_id);

/** Cuenta de Instagram en la que esta persona puede automatizar, o null. Misma regla que can_publish() en la base. */
async function mine(db: any, req: Request, id: string) {
  const { data: { user } } = await db.auth.getUser((req.headers.get('Authorization') || '').replace('Bearer ', '')); if (!user) return null;
  const { data: p } = await db.from('profiles').select('role,can_publish,creator_id').eq('id', user.id).maybeSingle(); if (!p) return null;
  if (p.role !== 'admin') {
    if (!p.can_publish || !['analista', 'creador'].includes(p.role)) return null;
    if (p.role === 'creador') { const { data: own } = p.creator_id ? await db.from('creator_accounts').select('account_id').eq('creator_id', p.creator_id).eq('account_id', id).maybeSingle() : { data: null }; if (!own) return null; }
  }
  return (await db.from('social_accounts').select('*').eq('id', id).eq('platform', 'instagram').eq('api_enabled', true).maybeSingle()).data;
}

async function check(db: any, token: string) {
  const perms = (await call(`${G}/me/permissions?${new URLSearchParams({ access_token: token })}`)).data || [];
  const missing = PUBLISH_SCOPES.filter((s) => !perms.some((p: any) => p.permission === s && p.status === 'granted'));
  const ps = await pages(token);
  const { data: accounts } = await db.from('social_accounts').select('id,platform,handle,external_id').eq('api_enabled', true).in('platform', ['instagram', 'facebook']);
  return { missing, accounts: (accounts || []).map((a: any) => { const p = pageOf(ps, a); return { id: a.id, platform: a.platform, handle: a.handle, ok: !!p && (!p.tasks || p.tasks.includes('CREATE_CONTENT')) }; }) };
}

/** Deja la publicación en el historial con creador, tema y etapa ya puestos. meta-sync la reconoce por su clave y solo agrega métricas. */
async function record(db: any, job: any, acc: any, id: string | null, permalink: string | null) {
  const { data: plan } = job.plan_id ? await db.from('content_plan').select('*').eq('id', job.plan_id).maybeSingle() : { data: null };
  let post_id: string | null = null;
  if (id) {
    const key = `${job.platform}|${id}`; const when = ecDateTime(new Date().toISOString());
    const { error } = await db.from('posts').upsert([{ id: `${job.platform === 'instagram' ? 'ig' : 'fb'}_${id}`, external_id: id, url: permalink, platform: job.platform, account_id: job.account_id, creator_id: plan?.creator_id || null, unit_id: acc.unit_id,
      published_at: when.date, published_time: when.time, title: Array.from(job.caption.split('\n')[0]).slice(0, 120).join('') || plan?.title || '(sin texto)', format: job.format, topic: plan?.topic || null, objective: plan?.objective || null, funnel_stage: plan?.funnel_stage || null,
      source: 'api', dedupe_key: key }], { onConflict: 'dedupe_key', ignoreDuplicates: true });
    if (error) console.error('posts', error.message);
    else post_id = (await db.from('posts').select('id').eq('dedupe_key', key).maybeSingle()).data?.id || null;
  }
  if (plan) await db.from('content_plan').update({ status: 'publicado', ...(post_id ? { post_id } : {}) }).eq('id', plan.id);
}

/** Los archivos ya publicados se borran a los 7 días para no llenar el almacenamiento (la publicación sigue en la red). */
async function cleanup(db: any) {
  const { data: old } = await db.from('publish_jobs').select('id,media').eq('status', 'publicado').is('media_cleaned_at', null).lt('published_at', new Date(Date.now() - 7 * 86400000).toISOString()).limit(20);
  for (const j of old || []) {
    const paths = j.media.map((m: any) => m.path); const free: string[] = [];
    for (const p of paths) {
      const { data: use, error } = await db.from('content_plan').select('id,status').contains('media', JSON.stringify([{ path: p }]));
      if (!error && (use || []).every((r: any) => r.status === 'publicado')) free.push(p);
    }
    if (free.length < paths.length) continue; // otra pieza todavía lo necesita
    const { error } = await db.storage.from('plan-media').remove(free);
    if (!error) await db.from('publish_jobs').update({ media_cleaned_at: new Date().toISOString() }).eq('id', j.id);
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  try {
    const token = Deno.env.get('META_PUBLISH_TOKEN');
    const body = await req.json().catch(() => ({}));
    if (body.mode === 'audio') {
      const acc = await mine(db, req, String(body.account_id || '')); if (!acc) return json({ error: 'No tiene permiso para automatizar en esta cuenta.' }, 403);
      if (!token) return json({ error: 'Falta el secreto META_PUBLISH_TOKEN en Supabase.' });
      try {
        const page = pageOf(await pages(token), acc); if (!page) return json({ error: 'El token de publicación no tiene acceso a esta cuenta.' });
        return json({ audio: await searchAudio({ page: acc.external_id, token: page.access_token, graph: G }, String(body.q || '').slice(0, 80)) });
      } catch (e) { return json({ error: `Instagram no entregó la música: ${(e as Error).message}` }); }
    }
    await authorize(req, db);
    if (body.mode === 'check') {
      if (!token) return json({ error: 'Falta el secreto META_PUBLISH_TOKEN en Supabase.' });
      try { return json(await check(db, token)); } catch (e) { return json({ error: `Meta respondió: ${(e as Error).message}` }); }
    }
    const { data: jobs, error } = await db.rpc('claim_publish_jobs', { p_limit: 3 });
    if (error) throw new Error(error.message);
    const log: any[] = []; let ps: any[] | null = null;
    const set = async (id: string, v: Record<string, unknown>) => { const { error: e } = await db.from('publish_jobs').update({ ...v, updated_at: new Date().toISOString() }).eq('id', id); if (e) throw new Error(`publish_jobs: ${e.message}`); };
    for (const job of jobs || []) {
      try {
        if (!token) throw new MetaError('Falta el secreto META_PUBLISH_TOKEN en Supabase.', 0, false);
        ps ||= await pages(token);
        const { data: acc } = await db.from('social_accounts').select('*').eq('id', job.account_id).single();
        const page = acc && pageOf(ps, acc);
        if (!page) throw new MetaError('El token de publicación no tiene acceso a esta cuenta.', 0, false);
        if (Date.now() - Date.parse(job.scheduled_at) > MAX_WAIT_MIN * 60000) {
          await set(job.id, job.step.publishing ? { status: 'revisar', last_error: 'La red tarda demasiado en confirmar. Mire en la cuenta si la publicación salió.' } : { status: 'error', last_error: 'La red no terminó de procesar el archivo a tiempo.' });
          log.push({ id: job.id, status: 'tiempo agotado' }); continue;
        }
        const r = await advance(job, { page: acc.external_id, token: page.access_token, graph: G, upload: `https://rupload.facebook.com/video-upload/${V}`,
          save: (step) => set(job.id, { step }),
          url: async (path) => { const { data, error: e } = await db.storage.from('plan-media').createSignedUrl(path, 7200); if (e || !data) throw new MetaError(`No se encontró el archivo guardado (${e?.message || path}).`, 0, false); return data.signedUrl; } });
        if (r.status === 'publicado') {
          await set(job.id, { status: 'publicado', step: r.step, external_id: r.external_id ?? null, permalink: r.permalink ?? null, published_at: new Date().toISOString(), last_error: null });
          try { await record(db, job, acc, r.external_id ?? null, r.permalink ?? null); } catch (e) { console.error('historial', (e as Error).message); } // ya salió: esto no puede marcarla como fallida
        } else await set(job.id, { status: r.status, step: r.step, last_error: r.note || null, next_try_at: new Date(Date.now() + (r.wait || 60) * 1000).toISOString() });
        log.push({ id: job.id, status: r.status });
      } catch (e) {
        const retry = (e instanceof NoAnswer || (e instanceof MetaError && e.transient)) && job.tries + 1 < MAX_TRIES;
        const { data: now } = await db.from('publish_jobs').select('step').eq('id', job.id).single();
        // Si ya se había pedido publicar y no hubo respuesta clara, no se da por fallida: la revisa una persona.
        const unsure = !retry && now?.step?.publishing && !(e instanceof MetaError && !e.transient);
        await set(job.id, { status: retry ? 'publicando' : unsure ? 'revisar' : 'error', tries: job.tries + 1, last_error: (e as Error).message.slice(0, 500), next_try_at: new Date(Date.now() + 60000 * (job.tries + 1)).toISOString() });
        log.push({ id: job.id, status: retry ? 'reintento' : unsure ? 'revisar' : 'error', error: (e as Error).message });
      }
    }
    try { await cleanup(db); } catch (e) { console.error('limpieza', (e as Error).message); }
    return json({ jobs: log });
  } catch (e) {
    if (e instanceof Response) return new Response(e.body, { status: e.status, headers: cors });
    return json({ error: (e as Error).message }, 500);
  }
});
