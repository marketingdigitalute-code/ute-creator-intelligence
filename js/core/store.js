// =====================================================================
// Capa de datos. Dos adaptadores con la misma interfaz:
//   * LocalAdapter  -> IndexedDB del navegador (funciona sin servidor).
//   * SupabaseAdapter -> PostgreSQL en Supabase (cuando config.js tiene URL y anon key).
// Ninguna operación de importación sobrescribe filas: solo inserta.
// =====================================================================
import { CONFIG } from '../config.js';
import { formatFor, siblings } from './plan-order.js';

export const COLLECTIONS = ['units', 'creators', 'creator_assignments', 'accounts', 'posts', 'post_metrics',
  'account_snapshots', 'audiences', 'campaigns', 'imports', 'sync_runs', 'post_comment_stats', 'comment_handling', 'content_plan', 'creator_accounts', 'plan_events', 'plan_briefs', 'publish_jobs', 'publish_settings'];
const TABLE = { accounts: 'social_accounts' }; // nombre de tabla en Supabase
const tableOf = (c) => TABLE[c] || c;

// ---------------- IndexedDB mínimo ----------------
const DB_NAME = 'ute-creator-intelligence', DB_VER = 1;
function idb() {
  return new Promise((res, rej) => {
    if (!('indexedDB' in globalThis)) return rej(new Error('IndexedDB no disponible'));
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function kvGet(key) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction('kv').objectStore('kv').get(key); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
}
async function kvSet(key, val) {
  const db = await idb();
  return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(val, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

class LocalAdapter {
  constructor() { this.kind = 'local'; this.memoryOnly = false; }
  async loadAll() {
    const out = {};
    try { for (const c of COLLECTIONS) out[c] = (await kvGet(c)) || []; }
    catch (e) { this.memoryOnly = true; for (const c of COLLECTIONS) out[c] = []; }
    return out;
  }
  async save(c, rows) { if (!this.memoryOnly) { try { await kvSet(c, rows); } catch { this.memoryOnly = true; } } }
  async getMeta(k) { try { return await kvGet('meta:' + k); } catch { return null; } }
  async setMeta(k, v) { try { await kvSet('meta:' + k, v); } catch { /* sin persistencia */ } }
}

class SupabaseAdapter {
  constructor(client) { this.kind = 'supabase'; this.sb = client; }
  async loadAll() {
    const out = {};
    for (const c of COLLECTIONS) {
      const rows = []; let from = 0; const size = 1000;
      // paginación explícita: Supabase limita a 1000 filas por consulta
      for (;;) {
        const { data, error } = await this.sb.from(tableOf(c)).select('*').range(from, from + size - 1);
        if (error) { if (['sync_runs', 'post_comment_stats', 'comment_handling', 'content_plan', 'creator_accounts', 'plan_events', 'plan_briefs', 'publish_jobs', 'publish_settings'].includes(c)) break; throw new Error(`${c}: ${error.message}`); }
        rows.push(...data); if (data.length < size) break; from += size;
      }
      out[c] = rows;
    }
    return out;
  }
  async insert(c, rows) {
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await this.sb.from(tableOf(c)).insert(rows.slice(i, i + 500));
      if (error) throw new Error(`${c}: ${error.message}`);
    }
  }
  async update(c, id, patch) { const { error } = await this.sb.from(tableOf(c)).update(patch).eq('id', id); if (error) throw error; }
  async removeWhere(c, col, val) { const { error } = await this.sb.from(tableOf(c)).delete().eq(col, val); if (error) throw error; }
  async getMeta(k) { try { return JSON.parse(localStorage.getItem('uteci:' + k)); } catch { return null; } }
  async setMeta(k, v) { try { localStorage.setItem('uteci:' + k, JSON.stringify(v)); } catch { /* */ } }
}

// ---------------- Store ----------------
const listeners = new Set();
export const store = {
  state: Object.fromEntries(COLLECTIONS.map((c) => [c, []])),
  adapter: null,
  user: { name: 'Usuario local', role: 'admin', email: null },
  supabase: null,
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit() { for (const fn of listeners) fn(); },

  async init() {
    if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey && globalThis.supabase?.createClient) {
      this.supabase = globalThis.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey);
      this.adapter = new SupabaseAdapter(this.supabase);
    } else {
      this.adapter = new LocalAdapter();
      const u = await this.adapter.getMeta('local_user'); if (u) this.user = u;
    }
    return this.adapter.kind;
  },
  async load() { this.state = await this.adapter.loadAll(); this.emit(); },
  get mode() { return this.adapter?.kind; },
  get persistent() { return this.adapter?.kind === 'supabase' || !this.adapter?.memoryOnly; },
  isAdmin() { return this.user.role === 'admin'; },
  /** ¿Puede encender "Automatizado"? El permiso y las cuentas de cada quien los vuelve a revisar la base (creators-publish.sql). */
  canAutomate() { return this.isAdmin() || this.user.can_publish === true; },

  async insert(c, rows) {
    if (!rows.length) return;
    if (this.adapter.kind === 'supabase') await this.adapter.insert(c, rows.map(stripLocal));
    this.state[c] = this.state[c].concat(rows);
    if (this.adapter.kind === 'local') await this.adapter.save(c, this.state[c]);
    this.emit();
  },
  /** Planificación: crea o actualiza una pieza (es un plan de trabajo, se puede editar). */
  /** Marca quién hizo el último cambio. Las columnas que aún no existen en la base se omiten sin romper el guardado. */
  _missing: new Set(),
  _by(o) { const r = { ...o, updated_by_name: this.user.name || null }; for (const c of this._missing) delete r[c]; return r; },
  async _planTry(fn) {
    const tried = new Set(); // por llamada: varias a la vez pueden descubrir la misma columna faltante
    for (;;) {
      try { return await fn(); } catch (e) {
        const c = ['updated_by_name', 'sort_order', 'multi_id', 'audio'].find((k) => !tried.has(k) && (e.message || '').includes(k));
        if (!c) throw e; tried.add(c); this._missing.add(c);
      }
    }
  },
  /** ¿La base ya tiene esta columna de content_plan? (ver supabase/plan-multicuenta.sql) */
  planHas(col) {
    if (this.adapter?.kind !== 'supabase') return true;
    const r = (this.state.content_plan || [])[0];
    return !this._missing.has(col) && (!r || col in r);
  },
  /** Mueve u ordena piezas del calendario: solo cambia fecha y posición, nunca el contenido.
   *  La pantalla cambia de inmediato; lo que no se pueda guardar vuelve a su valor anterior y se lanza el error. */
  async movePlans(patches) {
    const cur = this.state.content_plan || []; const before = new Map(cur.map((r) => [r.id, r])); const now = new Date().toISOString();
    const todo = new Map(); for (const { id, ...p } of patches) { if (!this.planHas('sort_order')) delete p.sort_order; if (before.has(id) && Object.keys(p).length) todo.set(id, p); }
    // Igual que la regla de la base: si un creador cambia la fecha de algo aprobado, vuelve a revisión.
    const seen = (o, p) => (p.planned_date && p.planned_date !== o.planned_date && this.user.role === 'creador' && this.adapter.kind === 'supabase' && ['aprobado', 'publicado'].includes(o.status) ? { ...p, status: 'en_revision' } : p);
    this.state.content_plan = cur.map((r) => (todo.has(r.id) ? { ...r, ...seen(r, todo.get(r.id)), updated_at: now } : r));
    this.emit();
    if (this.adapter.kind === 'local') await this.adapter.save('content_plan', this.state.content_plan);
    else {
      const send = ([id, p]) => this._planTry(() => this.adapter.update('content_plan', id, this._by({ ...p, updated_at: now })));
      const ids = [...todo]; const res = await Promise.allSettled(ids.map(send)); const bad = res.map((x, i) => (x.status === 'rejected' ? ids[i] : null)).filter(Boolean);
      if (bad.length) {
        const undo = new Map(bad); for (const [id] of bad) todo.delete(id);
        // Solo se revierte lo que nadie volvió a cambiar mientras se guardaba.
        this.state.content_plan = this.state.content_plan.map((r) => { const p = undo.get(r.id); if (!p) return r; const o = before.get(r.id); const x = { ...r }; for (const k of Object.keys(seen(o, p))) if (x[k] === seen(o, p)[k]) x[k] = o[k]; return x; });
        this.emit();
      }
      await this._moveLog(todo, before); if (bad.length) throw res.find((x) => x.status === 'rejected').reason;
      return;
    }
    await this._moveLog(todo, before);
  },
  async _moveLog(done, before) {
    for (const [id, p] of done) {
      const old = before.get(id).planned_date;
      if (p.planned_date && p.planned_date !== old) { try { await this.planEvent(id, 'editado', `fecha: ${old} → ${p.planned_date}`); } catch (e) { console.warn('plan_events', e.message); } }
    }
  },
  /** Guarda una publicación y su réplica en otras cuentas (una fila por cuenta). Devuelve { id, failed: [cuentas] }.
   *  Las cuentas que se quitan de extraIds dejan de tener su réplica. */
  async savePlanMulti(row, extraIds = []) {
    const all = this.state.content_plan || []; const cur = row.id ? all.find((r) => r.id === row.id) : null;
    const sib = cur ? siblings(all, cur).filter((r) => r.id !== cur.id) : [];
    const want = [...new Set(extraIds)].filter((a) => a && a !== row.account_id);
    if (!want.length && !sib.length) return { id: await this.savePlan(row), failed: [] };
    if (!this.planHas('multi_id')) throw new Error('falta activar la opción multicuenta en la base de datos (supabase/plan-multicuenta.sql).');
    const multi_id = want.length ? cur?.multi_id || crypto.randomUUID() : null;
    const id = await this.savePlan({ ...row, multi_id });
    if (want.length && !this.planHas('multi_id')) throw new Error('la pieza se guardó en una sola cuenta: falta activar la opción multicuenta en la base de datos (supabase/plan-multicuenta.sql).');
    const failed = [];
    const { id: _i, sort_order: _s, ...base } = row;
    for (const accId of want) {
      const a = this.state.accounts.find((x) => x.id === accId); const old = sib.find((r) => r.account_id === accId);
      const rep = { ...base, account_id: accId, platform: a.platform, unit_id: a.unit_id || null, format: formatFor(a.platform, row.format), multi_id };
      if (old) rep.id = old.id; else if (cur?.sort_order != null) rep.sort_order = cur.sort_order;
      try { await this.savePlan(rep); } catch (e) { this._newId = null; failed.push(`${a.handle}: ${e.message}`); }
    }
    for (const r of sib) if (!want.includes(r.account_id)) { try { await this.deletePlan(r.id); } catch (e) { failed.push(e.message); } }
    return { id, failed };
  },
  async savePlan(row) {
    const now = new Date().toISOString();
    const exists = row.id && (this.state.content_plan || []).some((r) => r.id === row.id);
    if (exists) { const { id, ...patch } = row; await this._planTry(() => this.update('content_plan', id, this._by({ ...patch, updated_at: now }))); return id; }
    const mk = () => this._by({ ...row, id: row.id || this._newId || (this._newId = crypto.randomUUID()), created_by_name: this.user.name || null, created_at: now, updated_at: now });
    const full = await this._planTry(async () => { const f = mk(); if (this.adapter.kind === 'supabase') { const { created_at, ...ins } = f; const { error } = await this.supabase.from('content_plan').insert(ins); if (error) throw new Error(error.message); } return f; });
    this._newId = null;
    this.state.content_plan = (this.state.content_plan || []).concat(full);
    if (this.adapter.kind === 'local') await this.adapter.save('content_plan', this.state.content_plan);
    this.emit(); return full.id;
  },
  /** Bitácora de revisión de la planificación (solo agrega). */
  async planEvent(plan_id, action, note = null) {
    const row = { plan_id, action, note, by_name: this.user.name || null };
    if (this.adapter.kind === 'supabase') {
      const { data, error } = await this.supabase.from('plan_events').insert(row).select().single();
      if (error) throw new Error(error.message);
      this.state.plan_events = (this.state.plan_events || []).concat(data);
    } else {
      this.state.plan_events = (this.state.plan_events || []).concat({ ...row, id: Date.now() + Math.random(), at: new Date().toISOString() });
      await this.adapter.save('plan_events', this.state.plan_events);
    }
  },
  /** Cambia el estado de varias piezas y deja registro. Enviar: creador o equipo. Aprobar / pedir cambios: solo equipo (lo exige la base). */
  async reviewPlans(ids, action, note = null) {
    const now = new Date().toISOString();
    const patch = action === 'enviado' ? { status: 'en_revision', submitted_at: now }
      : action === 'aprobado' ? { status: 'aprobado', review_note: note, reviewed_by_name: this.user.name || null, reviewed_at: now }
      : action === 'cambios' ? { status: 'cambios', review_note: note, reviewed_by_name: this.user.name || null, reviewed_at: now } : null;
    for (const id of ids) {
      if (patch) {
        const pt = await this._planTry(async () => { const q = this._by(patch); if (this.adapter.kind === 'supabase') { const { error } = await this.supabase.from('content_plan').update(q).eq('id', id); if (error) throw new Error(error.message); } return q; });
        this.state.content_plan = this.state.content_plan.map((r) => (r.id === id ? { ...r, ...pt, updated_at: now } : r));
      }
      try { await this.planEvent(id, action, note); } catch (e) { console.warn('plan_events', e.message); }
    }
    if (this.adapter.kind === 'local') await this.adapter.save('content_plan', this.state.content_plan);
    this.emit();
  },
  /** Datos generales del plan de un mes (objetivos, etapa, pilares, KPIs, referencias). Uno por creador y mes. */
  async saveBrief(b) {
    const now = new Date().toISOString();
    const row = { ...b, updated_at: now, updated_by_name: this.user.name || null };
    const list = this.state.plan_briefs || [];
    const ex = list.find((x) => (x.id && x.id === b.id) || ((x.creator_id || null) === (b.creator_id || null) && x.month === b.month));
    if (ex) {
      const { id, created_at, created_by, ...patch } = { ...row, id: ex.id };
      if (this.adapter.kind === 'supabase') { const { error } = await this.supabase.from('plan_briefs').update(patch).eq('id', ex.id); if (error) throw new Error(error.message); }
      this.state.plan_briefs = list.map((x) => (x.id === ex.id ? { ...x, ...patch } : x));
    } else {
      const full = { ...row, id: crypto.randomUUID(), created_by_name: this.user.name || null, created_at: now };
      if (this.adapter.kind === 'supabase') { const { created_at, ...ins } = full; const { error } = await this.supabase.from('plan_briefs').insert(ins); if (error) throw new Error(error.message); }
      this.state.plan_briefs = list.concat(full);
    }
    if (this.adapter.kind === 'local') await this.adapter.save('plan_briefs', this.state.plan_briefs);
    this.emit();
  },
  async deletePlan(id) {
    if (this.adapter.kind === 'supabase') { const { error } = await this.supabase.from('content_plan').delete().eq('id', id); if (error) throw new Error(error.message); }
    this.state.content_plan = (this.state.content_plan || []).filter((r) => r.id !== id);
    if (this.adapter.kind === 'local') await this.adapter.save('content_plan', this.state.content_plan);
    this.emit();
  },
  /** Bitácora de gestión de comentarios: solo agrega registros ('gestionado' o 'reabierto'); nunca borra. */
  async logHandling(post_id, action, note = null) {
    const row = { post_id, action, note, by_name: this.user.name || null };
    if (this.adapter.kind === 'supabase') {
      const { data, error } = await this.supabase.from('comment_handling').insert(row).select().single();
      if (error) throw new Error(error.message);
      this.state.comment_handling = (this.state.comment_handling || []).concat(data);
    } else {
      this.state.comment_handling = (this.state.comment_handling || []).concat({ ...row, id: Date.now(), at: new Date().toISOString() });
      await this.adapter.save('comment_handling', this.state.comment_handling);
    }
    this.emit();
  },
  /** Asigna creador y etapa del embudo a una publicación (cualquier miembro). En Supabase usa la función classify_post, que deja registro. */
  async classifyPost(id, creator_id, funnel_stage) {
    if (this.adapter.kind === 'supabase') {
      const { error } = await this.supabase.rpc('classify_post', { p_post_id: id, p_creator_id: creator_id, p_funnel_stage: funnel_stage });
      if (error) throw error;
      this.state.posts = this.state.posts.map((r) => (r.id === id ? { ...r, creator_id, funnel_stage } : r));
      this.emit();
      return;
    }
    await this.update('posts', id, { creator_id, funnel_stage });
  },
  async update(c, id, patch) {
    if (this.adapter.kind === 'supabase') await this.adapter.update(c, id, patch);
    this.state[c] = this.state[c].map((r) => (r.id === id ? { ...r, ...patch } : r));
    if (this.adapter.kind === 'local') await this.adapter.save(c, this.state[c]);
    this.emit();
  },
  /** Borrado restringido a administradores (solo usado para quitar datos DEMO o revertir una importación). */
  async removeWhere(c, col, val) {
    if (!this.isAdmin()) throw new Error('Solo un administrador puede eliminar datos.');
    if (this.adapter.kind === 'supabase') await this.adapter.removeWhere(c, col, val);
    this.state[c] = this.state[c].filter((r) => r[col] !== val);
    if (this.adapter.kind === 'local') await this.adapter.save(c, this.state[c]);
    this.emit();
  },
  async clearDemo() {
    const order = ['post_metrics', 'audiences', 'account_snapshots', 'posts', 'campaigns', 'creator_assignments', 'accounts', 'creators', 'units', 'imports'];
    for (const c of order) await this.removeWhere(c, 'source', 'demo');
  },
  hasDemo() { return this.state.posts.some((p) => p.source === 'demo') || this.state.account_snapshots.some((s) => s.source === 'demo'); },
  async setLocalUser(u) { this.user = u; await this.adapter.setMeta('local_user', u); this.emit(); },
  getMeta(k) { return this.adapter.getMeta(k); },
  setMeta(k, v) { return this.adapter.setMeta(k, v); },

  /** Fecha del dato más reciente (se usa como "hoy" analítico). */
  /** Fecha de la publicación más reciente (referencia de los periodos para directivos). */
  lastPostDate() { let d = null; for (const p of this.state.posts) if (!d || p.published_at > d) d = p.published_at; return d; },
  lastDataDate() {
    let d = null;
    for (const s of this.state.account_snapshots) if (!d || s.date > d) d = s.date;
    for (const m of this.state.post_metrics) if (!d || m.captured_at > d) d = m.captured_at;
    return d;
  },
  lastUpdate() {
    let d = null;
    for (const i of this.state.imports) if (!d || i.created_at > d) d = i.created_at;
    for (const r of this.state.sync_runs) if (r.finished_at && (!d || r.finished_at > d)) d = r.finished_at;
    return d;
  },
};

// Campos de uso interno que no existen como columnas en Supabase.
function stripLocal(r) { const { _tmp, ...rest } = r; return rest; }

// ---------------- Autenticación (solo modo Supabase) ----------------
export async function signIn(email, password) {
  const { error } = await store.supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error.message);
  return loadProfile();
}
export async function loadProfile() {
  const { data: { session } } = await store.supabase.auth.getSession();
  if (!session) return null;
  const { data } = await store.supabase.from('profiles').select('*').eq('id', session.user.id).single();
  store.user = { id: session.user.id, email: session.user.email, name: data?.full_name || session.user.email, role: data?.role || 'analista', creator_id: data?.creator_id || null, can_publish: data?.can_publish === true };
  return store.user;
}
export async function signOut() { await store.supabase.auth.signOut(); location.reload(); }

export const uid = (p = 'id') => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
