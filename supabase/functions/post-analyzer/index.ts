// =====================================================================
// post-analyzer: análisis de IA de UNA publicación (opcional).
// - Usa solo datos reales guardados en la base: métricas de la última captura y
//   la mediana de la propia cuenta. No inventa cifras ni datos que falten.
// - La clave de IA vive solo en el servidor: `supabase secrets set ANTHROPIC_API_KEY=...`
// - Cualquier usuario autenticado del equipo (admin o analista) puede pedirlo.
// - Límite diario configurable (AI_DAILY_LIMIT, por defecto 50) para controlar costo.
// - Cada análisis se guarda (insert-only) en post_ai_analyses.
// =====================================================================
import Anthropic from 'npm:@anthropic-ai/sdk';
import { admin, cors, json } from '../_shared/common.ts';

const MODEL = Deno.env.get('AI_MODEL') || 'claude-opus-5-5';
const KEYS = ['reach', 'views', 'likes', 'comments', 'shares', 'saves', 'profile_visits', 'avg_watch_s', 'completion_rate', 'clicks', 'leads'];

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['resumen', 'fortalezas', 'debilidades', 'recomendaciones', 'confianza'],
  properties: {
    resumen: { type: 'string', description: 'Una o dos frases: cómo le fue frente a su cuenta.' },
    fortalezas: { type: 'array', items: { type: 'string' } },
    debilidades: { type: 'array', items: { type: 'string' } },
    recomendaciones: { type: 'array', items: { type: 'string' } },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
  },
};

const SYSTEM = `Eres analista de marketing digital de una universidad ecuatoriana. Analizas UNA publicación de redes sociales para la Dirección de Marketing.
Reglas:
- Usa solo los datos entregados. Si un dato es null, no está disponible: no lo estimes ni lo trates como cero.
- Compara siempre contra la mediana de la propia cuenta, no contra otras plataformas.
- Si la publicación tiene menos de 7 días entre publicación y captura, advierte que sus métricas aún crecen.
- La correlación no es causalidad: formula las recomendaciones como hipótesis a probar.
- Español neutro, frases cortas y directas. Máximo 3 puntos por lista.
- Confianza baja si la cuenta tiene pocas publicaciones de referencia o faltan métricas clave.`;

const median = (a: number[]) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = admin();
  try {
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: 'No autorizado' }, 401);
    const { data: prof } = await db.from('profiles').select('role').eq('id', user.id).single();
    if (!prof) return json({ error: 'Usuario sin perfil en la plataforma' }, 403);
    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'Falta configurar ANTHROPIC_API_KEY en los secretos de Supabase.' }, 501);

    const { post_id } = await req.json();
    if (typeof post_id !== 'string') return json({ error: 'post_id requerido' }, 400);

    const limit = Number(Deno.env.get('AI_DAILY_LIMIT') || 50);
    const today = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);
    const { count } = await db.from('post_ai_analyses').select('id', { count: 'exact', head: true }).gte('created_at', `${today}T05:00:00Z`);
    if ((count || 0) >= limit) return json({ error: `Se alcanzó el límite diario de ${limit} análisis.` }, 429);

    const { data: post } = await db.from('posts').select('*').eq('id', post_id).single();
    if (!post) return json({ error: 'Publicación no encontrada' }, 404);
    if (post.source === 'demo') return json({ error: 'No se analizan publicaciones DEMO.' }, 400);
    const { data: acc } = await db.from('social_accounts').select('handle,platform,owner_type,name').eq('id', post.account_id).single();
    const { data: latest } = await db.from('post_latest_metrics').select('*').eq('post_id', post_id).maybeSingle();
    if (!latest) return json({ error: 'La publicación no tiene métricas guardadas.' }, 400);

    // Referencia: últimas 200 publicaciones de la misma cuenta
    const { data: sib } = await db.from('posts').select('id').eq('account_id', post.account_id).order('published_at', { ascending: false }).limit(200);
    const ids = (sib || []).map((r: { id: string }) => r.id);
    const { data: sibM } = ids.length ? await db.from('post_latest_metrics').select('*').in('post_id', ids) : { data: [] };
    const baseline: Record<string, number | null> = {};
    for (const k of KEYS) baseline[k] = median((sibM || []).map((m: Record<string, unknown>) => m[k]).filter((v): v is number => typeof v === 'number'));

    const metrics: Record<string, unknown> = {};
    for (const k of KEYS) metrics[k] = latest[k] ?? null;
    const payload = {
      plataforma: post.platform, cuenta: acc?.handle, tipo_cuenta: acc?.owner_type, formato: post.format, duracion_s: post.duration_s,
      titulo_o_texto: post.title, tema: post.topic, objetivo: post.objective, fecha: post.published_at, hora_local: post.published_time,
      fecha_captura: latest.captured_at, metricas: metrics, mediana_de_la_cuenta: baseline, publicaciones_de_referencia: (sibM || []).length,
    };

    const client = new Anthropic();
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: `Datos de la publicación (JSON):\n${JSON.stringify(payload)}` }],
    } as never);
    // deno-lint-ignore no-explicit-any
    const r = res as any;
    if (r.stop_reason === 'refusal') return json({ error: 'El modelo no pudo analizar esta publicación.' }, 422);
    const text = (r.content || []).filter((b: { type: string }) => b.type === 'text').map((b: { text: string }) => b.text).join('');
    let result;
    try { result = JSON.parse(text); } catch { return json({ error: 'Respuesta de IA no válida.' }, 502); }

    const row = { post_id, model: r.model || MODEL, metrics_captured_at: latest.captured_at, result, requested_by: user.id };
    const { data: saved, error } = await db.from('post_ai_analyses').insert(row).select('created_at,model').single();
    if (error) throw error;
    return json({ result, created_at: saved.created_at, model: saved.model });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'La clave de IA no es válida.' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Límite de la API de IA alcanzado; intente en unos minutos.' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `Error de la API de IA (${e.status})` }, 502);
    return json({ error: (e as Error).message || String(e) }, 500);
  }
});
