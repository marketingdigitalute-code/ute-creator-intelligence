// =====================================================================
// Importación de archivos (lógica pura; el parseo XLSX/CSV lo hace
// SheetJS en la interfaz y entrega filas como objetos).
// Flujo: autoMap -> analyze (valida, normaliza, detecta duplicados)
//        -> commitPlan (filas a insertar + registro de importación).
// Nunca se modifican filas existentes: solo se agregan.
// =====================================================================
import { latestByPost } from '../core/metrics.js';
import { creatorUnitAt } from '../core/analytics.js';

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9@._]+/g, ' ').trim();

// ---------- Definición de datasets y sinónimos de columnas ----------
// Los sinónimos incluyen nombres típicos de Meta Business Suite y TikTok Studio (es/en).
export const DATASETS = {
  publicaciones: {
    label: 'Métricas por publicación', needsCutDate: true,
    fields: {
      plataforma: { req: true, syn: ['plataforma', 'platform', 'red social', 'red'] },
      cuenta: { req: true, syn: ['cuenta', 'nombre de usuario de la cuenta', 'account username', 'account', 'usuario', 'username', 'perfil', 'nombre de la cuenta', 'account username', 'page name', 'nombre de la pagina'] },
      id_publicacion: { syn: ['id publicacion', 'id', 'post id', 'identificador de la publicacion', 'media id', 'video id', 'item id'] },
      url: { syn: ['url', 'enlace', 'link', 'permalink', 'enlace permanente', 'video link'] },
      miniatura: { exact: true, syn: ['miniatura', 'thumbnail', 'thumbnail url', 'portada', 'cover image url', 'image url'] },
      fecha_publicacion: { req: true, type: 'date', syn: ['fecha publicacion', 'fecha de publicacion', 'hora de publicacion', 'publish time', 'post time', 'date posted', 'fecha', 'created'] },
      hora_publicacion: { exact: true, syn: ['hora', 'hora publicacion', 'publish hour', 'hora local'] },
      titulo: { exact: true, syn: ['titulo', 'title', 'video title', 'titulo del video', 'nombre de la publicacion'] },
      texto: { exact: true, syn: ['descripcion', 'description', 'pie de foto', 'caption', 'texto'] },
      creador: { syn: ['creador', 'creator', 'creadora', 'autor'] },
      unidad: { syn: ['unidad', 'facultad', 'unit', 'faculty'] },
      tema: { syn: ['tema', 'tematica', 'topic', 'categoria'] },
      objetivo: { syn: ['objetivo', 'objective', 'goal'] },
      etapa_embudo: { syn: ['etapa embudo', 'etapa del embudo', 'embudo', 'funnel', 'funnel stage', 'etapa'] },
      formato: { syn: ['formato', 'tipo de publicacion', 'tipo', 'post type', 'format', 'media type'] },
      duracion_s: { type: 'num', syn: ['duracion s', 'duracion', 'duration', 'video duration', 'duracion del video'] },
      campana: { syn: ['campana', 'campaign'] },
      alcance: { type: 'num', syn: ['alcance', 'reach', 'cuentas alcanzadas', 'reached audience', 'espectadores', 'viewers'] },
      impresiones: { type: 'num', syn: ['impresiones', 'impressions'] },
      alcance_pagado: { type: 'num', exact: true, syn: ['alcance pagado', 'paid reach', 'alcance de pago', 'alcance promocionado'] },
      reproducciones_pagadas: { type: 'num', exact: true, syn: ['visualizaciones de publicaciones promocionadas', 'reproducciones pagadas', 'paid views', 'visualizaciones pagadas', 'reproducciones de pago'] },
      nuevos_seguidores: { type: 'num', exact: true, syn: ['nuevos seguidores', 'seguimientos', 'follows', 'new followers'] },
      reproducciones: { type: 'num', syn: ['reproducciones', 'visualizaciones', 'views', 'video views', 'plays', 'reproducciones de video'] },
      reproducciones_3s: { type: 'num', syn: ['reproducciones de video de 3 segundos', 'reproducciones 3s', 'reproducciones de 3 segundos', '3 second video views', 'visualizaciones de 3 segundos'] },
      tiempo_promedio_s: { type: 'num', syn: ['tiempo promedio s', 'tiempo promedio de reproduccion', 'average watch time', 'average time watched', 'tiempo de visualizacion promedio'] },
      tiempo_total_s: { type: 'num', syn: ['tiempo total s', 'tiempo total de reproduccion', 'total time watched', 'total play time', 'tiempo de visualizacion total'] },
      porcentaje_finalizacion: { type: 'pct', syn: ['porcentaje finalizacion', 'porcentaje de finalizacion', 'full video watched rate', 'completion rate', 'vieron el video completo'] },
      me_gusta: { type: 'num', syn: ['me gusta', 'likes', 'reacciones', 'reactions'] },
      comentarios: { type: 'num', syn: ['comentarios', 'comments'] },
      compartidos: { type: 'num', syn: ['compartidos', 'shares', 'veces que se compartio', 'veces compartido'] },
      guardados: { type: 'num', syn: ['guardados', 'saves', 'saved', 'veces que se guardo', 'veces guardado', 'favoritos', 'add to favorites', 'favorites'] },
      visitas_perfil: { type: 'num', syn: ['visitas perfil', 'visitas al perfil', 'profile visits', 'profile views'] },
      clics: { type: 'num', syn: ['clics', 'clicks', 'clics en el enlace', 'link clicks', 'website clicks'] },
      leads: { type: 'num', syn: ['leads', 'clientes potenciales', 'registros', 'lead submissions'] },
      conversiones: { type: 'num', syn: ['conversiones', 'conversions'] },
      fecha_captura: { type: 'date', syn: ['fecha captura', 'fecha de captura', 'fecha de corte', 'captured at', 'data date'] },
    },
  },
  seguidores: {
    label: 'Seguidores históricos',
    fields: {
      plataforma: { req: true, syn: ['plataforma', 'platform', 'red'] },
      cuenta: { req: true, syn: ['cuenta', 'account', 'usuario', 'perfil', 'page name'] },
      fecha: { req: true, type: 'date', syn: ['fecha', 'fecha de corte', 'date', 'mes', 'month'] },
      seguidores: { type: 'num', syn: ['seguidores', 'followers', 'seguidores totales', 'total followers', 'followers count'] },
      ganados: { type: 'num', syn: ['ganados', 'seguidores ganados', 'nuevos seguidores', 'new followers', 'follows', 'seguimientos'] },
      perdidos: { type: 'num', syn: ['perdidos', 'seguidores perdidos', 'unfollows', 'dejaron de seguir'] },
      visitas_perfil: { type: 'num', syn: ['visitas perfil', 'visitas al perfil', 'profile visits', 'profile views'] },
      clics_web: { type: 'num', syn: ['clics web', 'clics al sitio web', 'website clicks', 'toques en el enlace'] },
      alcance_cuenta: { type: 'num', syn: ['alcance cuenta', 'alcance', 'reach', 'cuentas alcanzadas'] },
      alcance_seguidores: { type: 'num', exact: true, syn: ['alcance seguidores', 'alcance de seguidores', 'followers reach', 'reach followers', 'seguidores alcanzados'] },
      alcance_no_seguidores: { type: 'num', exact: true, syn: ['alcance no seguidores', 'alcance de no seguidores', 'non followers reach', 'reach non followers', 'no seguidores alcanzados'] },
      clics_contacto: { type: 'num', exact: true, syn: ['clics contacto', 'clics en contacto', 'toques en botones de contacto', 'contact button taps', 'clics en botones de contacto'] },
    },
  },
  creadores: {
    label: 'Creadores',
    fields: {
      nombre: { req: true, syn: ['nombre', 'name', 'creador'] },
      unidad: { syn: ['unidad', 'facultad', 'unit'] },
      instagram: { syn: ['instagram', 'usuario instagram', 'ig'] },
      tiktok: { syn: ['tiktok', 'usuario tiktok', 'tt'] },
      facebook: { syn: ['facebook', 'fb'] },
      foto_url: { syn: ['foto', 'foto url', 'photo', 'imagen'] },
      fecha_inicio: { type: 'date', syn: ['fecha inicio', 'desde', 'start date'] },
    },
  },
  audiencias: {
    label: 'Audiencias', needsCutDate: false,
    fields: {
      plataforma: { req: true, syn: ['plataforma', 'platform'] },
      cuenta: { req: true, syn: ['cuenta', 'account', 'usuario'] },
      fecha: { req: true, type: 'date', syn: ['fecha', 'fecha de corte', 'date'] },
      tipo_audiencia: { req: true, syn: ['tipo audiencia', 'tipo de audiencia', 'audiencia', 'audience type'] },
      dimension: { req: true, syn: ['dimension', 'dimensión', 'breakdown'] },
      valor: { req: true, syn: ['valor', 'categoria', 'key', 'ciudad', 'pais', 'edad', 'genero'] },
      porcentaje: { req: true, type: 'pct', syn: ['porcentaje', 'percent', 'percentage', '%', 'share'] },
    },
  },
  campanas: {
    label: 'Campañas',
    fields: {
      nombre: { req: true, syn: ['nombre', 'campana', 'campaign', 'name'] },
      objetivo: { syn: ['objetivo', 'objective'] },
      unidad: { syn: ['unidad', 'facultad'] },
      fecha_inicio: { req: true, type: 'date', syn: ['fecha inicio', 'inicio', 'start'] },
      fecha_fin: { req: true, type: 'date', syn: ['fecha fin', 'fin', 'end'] },
      plataformas: { syn: ['plataformas', 'platforms'] },
      creadores: { syn: ['creadores', 'creators'] },
      inversion: { type: 'num', syn: ['inversion', 'presupuesto', 'investment', 'budget'] },
      indicadores: { syn: ['indicadores', 'indicadores de exito', 'kpis'] },
    },
  },
};

/** Ejemplo de filas para las plantillas descargables. */
export const TEMPLATE_EXAMPLES = {
  publicaciones: { plataforma: 'instagram', cuenta: '@ute.ec', id_publicacion: '18012345678901234', url: 'https://www.instagram.com/reel/XXXX/', fecha_publicacion: '2026-11-03', hora_publicacion: '18:30', titulo: 'Un día en Ingeniería', creador: 'Nombre Apellido', unidad: 'Facultad de Ingeniería', tema: 'Experiencias estudiantiles', objetivo: 'Posicionamiento', etapa_embudo: 'Reconocimiento', formato: 'reel', duracion_s: 42, campana: '', alcance: 12500, impresiones: '', reproducciones: 21000, reproducciones_3s: '', tiempo_promedio_s: 9.4, tiempo_total_s: 197400, porcentaje_finalizacion: '', me_gusta: 830, comentarios: 41, compartidos: 120, guardados: 64, visitas_perfil: 210, clics: '', leads: '', conversiones: '', fecha_captura: '2026-12-01' },
  seguidores: { plataforma: 'instagram', cuenta: '@ute.ec', fecha: '2026-11-30', seguidores: 98000, ganados: 2100, perdidos: 450, visitas_perfil: 8700, clics_web: 410, alcance_cuenta: 150000 },
  creadores: { nombre: 'Nombre Apellido', unidad: 'Facultad de Ingeniería', instagram: '@usuario', tiktok: '@usuario', facebook: '', foto_url: '', fecha_inicio: '2026-01-01' },
  audiencias: { plataforma: 'instagram', cuenta: '@ute.ec', fecha: '2026-11-30', tipo_audiencia: 'seguidores', dimension: 'ciudad', valor: 'Quito', porcentaje: 46.2 },
  campanas: { nombre: 'Admisiones 2027', objetivo: 'Captación de aspirantes', unidad: 'Institucional UTE', fecha_inicio: '2027-01-05', fecha_fin: '2027-02-20', plataformas: 'instagram; tiktok', creadores: 'Nombre Apellido; Otro Nombre', inversion: 3000, indicadores: 'Leads ≥ 500' },
};

// ---------- Mapeo automático ----------
export function autoMap(headers, dataset) {
  const fields = DATASETS[dataset].fields; const used = new Set(); const map = {};
  const H = headers.map((h) => ({ h, n: norm(h) }));
  // 1) coincidencia exacta con el nombre del campo o un sinónimo
  for (const [f, def] of Object.entries(fields)) {
    const cands = [norm(f.replace(/_/g, ' ')), ...def.syn.map(norm)];
    const hit = H.find((x) => !used.has(x.h) && cands.includes(x.n));
    if (hit) { map[f] = hit.h; used.add(hit.h); }
  }
  // 2) coincidencia parcial (el encabezado contiene el sinónimo)
  for (const [f, def] of Object.entries(fields)) {
    if (map[f] || def.exact) continue;
    const cands = def.syn.map(norm).filter((s) => s.length > 3);
    const hit = H.find((x) => !used.has(x.h) && cands.some((c) => x.n.includes(c)));
    if (hit) { map[f] = hit.h; used.add(hit.h); }
  }
  return map;
}

// ---------- Normalización de valores ----------
const NULLS = new Set(['', '-', '--', 'n/a', 'na', 'nd', 'n d', 'no disponible', 'null', 'none', 'sin dato']);
/** Número: distingue vacío (null) de cero (0). Acepta 1.234,5 / 1,234.5 / 12,5 % */
export function parseNum(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim();
  if (NULLS.has(s.toLowerCase())) return null;
  s = s.replace(/[%\s$US]/g, '');
  const lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (lastComma >= 0) s = /^-?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  else if (lastDot >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Detecta el orden día/mes de una columna de fechas con barras. */
export function detectDateOrder(values) {
  let dmy = 0, mdy = 0;
  for (const v of values) {
    const m = String(v ?? '').match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (!m) continue;
    if (+m[1] > 12) dmy++; if (+m[2] > 12) mdy++;
  }
  return { order: mdy > dmy ? 'mdy' : 'dmy', ambiguous: dmy === 0 && mdy === 0 };
}
export function parseDate(v, order = 'dmy') {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) { // serial de Excel
    const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return order === 'mdy' ? valid(y, +m[1], +m[2]) : valid(y, +m[2], +m[1]); }
  m = s.match(/^(\d{4})-(\d{1,2})$/); // mes: se toma el último día
  if (m) { const d = new Date(+m[1], +m[2], 0); return valid(+m[1], +m[2], d.getDate()); }
  return undefined; // inválida
}
function valid(y, mo, d) {
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return undefined;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** Hora de publicación HH:MM (24 h) desde texto, fecha-hora o serial de Excel. null si no hay hora. */
export function parseTime(v) {
  if (v === null || v === undefined || v === '') return null;
  const hm = (h, m) => (h >= 0 && h < 24 && m >= 0 && m < 60 ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` : null);
  if (v instanceof Date && !isNaN(v)) return v.getHours() || v.getMinutes() ? hm(v.getHours(), v.getMinutes()) : null;
  if (typeof v === 'number') { const f = v % 1; if (!f) return null; const min = Math.round(f * 1440) % 1440; return hm(Math.floor(min / 60), min % 60); }
  const m = String(v).match(/(?:^|[T\s])(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?\s*m\.?)?/i);
  if (!m) return null;
  let h = +m[1]; const ap = m[3]?.toLowerCase().replace(/[.\s]/g, '');
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  return hm(h, +m[2]);
}
export function parsePlatform(v) {
  const s = norm(v);
  if (/insta|^ig$/.test(s)) return 'instagram';
  if (/face|^fb$|meta/.test(s)) return 'facebook';
  if (/tik|^tt$/.test(s)) return 'tiktok';
  return null;
}
export function parseFormat(v, platform) {
  const s = norm(v);
  if (!s) return platform === 'tiktok' ? 'tiktok' : null;
  if (/reel/.test(s)) return 'reel';
  if (/carr|carousel|album|secuencia/.test(s)) return 'carrusel';
  if (/hist|stor/.test(s)) return 'historia';
  if (/tiktok/.test(s)) return 'tiktok';
  if (/video|clip/.test(s)) return platform === 'tiktok' ? 'tiktok' : 'video';
  if (/imag|foto|photo|image|estat|^post$|publicacion/.test(s)) return 'imagen';
  return 'otro';
}
/** Etapa del embudo: acepta español, inglés y siglas TOFU/MOFU/BOFU. */
export function parseFunnel(v) {
  const s = norm(v); if (!s) return null;
  if (/recon|aware|tofu|alcance|descubr/.test(s)) return 'reconocimiento';
  if (/consid|mofu|interes|evalua/.test(s)) return 'consideracion';
  if (/conver|bofu|accion|decision|venta|captac/.test(s)) return 'conversion';
  if (/fideli|retenc|loyal|comunidad|advoc/.test(s)) return 'fidelizacion';
  return undefined;
}
/** Título corto: primera línea con texto, máx. 90 caracteres (los exports de Meta traen el texto completo). */
const shortTitle = (t) => { if (!t) return ''; const l = String(t).split(/\n/).map((x) => x.trim()).find(Boolean) || ''; return l.length > 90 ? `${l.slice(0, 88).trim()}…` : l; };
const handleKey = (h) => norm(h).replace(/^@/, '');

// ---------- Análisis ----------
/**
 * @param rows filas del archivo (objetos con los encabezados originales)
 * @param ctx { dataset, mapping, state, cutDate, createCreators, user, fileName }
 */
export function analyze(rows, ctx) {
  const { dataset, mapping, state } = ctx;
  const def = DATASETS[dataset].fields;
  const errors = [], warnings = [];
  const get = (row, f) => (mapping[f] ? row[mapping[f]] : undefined);

  const missingReq = Object.entries(def).filter(([f, d]) => d.req && !mapping[f]).map(([f]) => f);
  if (missingReq.length) return { ok: false, fatal: `Faltan columnas obligatorias: ${missingReq.join(', ')}. Relaciónelas manualmente.`, errors, warnings };

  // Orden de fechas por columna
  const orders = {};
  for (const [f, d] of Object.entries(def)) if (d.type === 'date' && mapping[f]) {
    const o = detectDateOrder(rows.map((r) => get(r, f))); orders[f] = o.order;
    // Meta Business Suite exporta siempre mes/día/año ("Hora de publicación" / "Publish time"), aunque el idioma sea español.
    const metaCol = /^(hora de publicacion|publish time)$/.test(norm(mapping[f]));
    if (o.ambiguous && metaCol) orders[f] = 'mdy';
    else if (o.ambiguous && rows.some((r) => /\//.test(String(get(r, f) ?? '')))) warnings.push(`La columna "${mapping[f]}" tiene fechas con barras que pueden leerse como día/mes o mes/día. Se interpretaron como día/mes/año.`);
  }

  // Normaliza cada fila
  const clean = [];
  rows.forEach((row, i) => {
    const line = i + 2; const out = {}; const rowErr = [];
    for (const [f, d] of Object.entries(def)) {
      const raw = get(row, f);
      if (d.type === 'num' || d.type === 'pct') {
        let n = parseNum(raw);
        if (Number.isNaN(n)) { rowErr.push(`"${f}" no es un número (${raw})`); n = null; }
        else if (n !== null && n < 0) { rowErr.push(`"${f}" es negativo`); n = null; }
        if (d.type === 'pct' && n !== null && n > 0 && n <= 1 && String(raw).indexOf('%') < 0) n = n * 100; // 0,46 -> 46 %
        out[f] = n;
      } else if (d.type === 'date') {
        const dt = parseDate(raw, orders[f]);
        if (dt === undefined) { rowErr.push(`"${f}" no es una fecha válida (${raw})`); out[f] = null; } else out[f] = dt;
      } else out[f] = raw === undefined || raw === null ? null : String(raw).trim() || null;
      if (d.req && (out[f] === null || out[f] === undefined)) rowErr.push(`falta "${f}"`);
    }
    if (dataset === 'publicaciones') out.hora_publicacion = parseTime(get(row, 'hora_publicacion')) ?? parseTime(get(row, 'fecha_publicacion'));
    if ('plataforma' in def) { out.plataforma = parsePlatform(out.plataforma); if (!out.plataforma) rowErr.push('plataforma no reconocida (use instagram, facebook o tiktok)'); }
    if (rowErr.length) errors.push({ line, msg: rowErr.join('; ') }); else clean.push({ ...out, _line: line, _raw: row });
  });

  const fn = { publicaciones: analyzePosts, seguidores: analyzeSnapshots, creadores: analyzeCreators, audiencias: analyzeAudiences, campanas: analyzeCampaigns }[dataset];
  const res = fn(clean, ctx, warnings);
  return { ok: true, dataset, total: rows.length, errors, warnings, ...res };
}

function findAccount(state, platform, handle, pending) {
  const k = handleKey(handle);
  return state.accounts.find((a) => a.platform === platform && handleKey(a.handle) === k)
    || pending.find((a) => a.platform === platform && handleKey(a.handle) === k);
}
function findUnit(state, name) {
  if (!name) return null; const k = norm(name);
  return state.units.find((u) => norm(u.name) === k || norm(u.name).replace(/ demo$/, '') === k || u.id === name)
    || state.units.find((u) => norm(u.name).includes(k)) || null;
}
// Adivina la unidad de una cuenta nueva por su nombre (p. ej. la página de Facebook "Facultad de Medicina Veterinaria y Agronomía UTE").
// Solo asigna si hay una coincidencia clara y única; si no, la deja sin unidad para que el usuario decida.
const STOP = new Set(['facultad', 'de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'ciencias', 'sede', 'campus', 'ute', 'universidad', 'demo', 'en', 'oficial']);
const toks = (x) => norm(x).replace(/[_@.\-]/g, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t));
export function guessUnit(state, name) {
  const n = norm(name || '').replace(/[_@.\-]/g, ' ').trim();
  if (/^(universidad ute|ute oficial|ute ec|ute)$/.test(n)) return state.units.find((u) => u.type === 'institucional')?.id || null;
  const at = new Set(toks(name)); if (!at.size) return null;
  const sc = state.units.filter((u) => u.active !== false).map((u) => { const k = toks(u.name); const hit = k.filter((t) => at.has(t) || [...at].some((a) => a.length > 4 && (t.startsWith(a) || a.startsWith(t)))).length; return { u, r: k.length ? hit / k.length : 0 }; })
    .filter((x) => x.r >= 0.6).sort((a, b) => b.r - a.r);
  return sc.length && (sc.length === 1 || sc[0].r > sc[1].r) ? sc[0].u.id : null;
}
function findCreator(state, name, pending = []) {
  if (!name) return null; const k = norm(name).replace(/ demo$/, '');
  const all = [...state.creators, ...pending];
  return all.find((c) => norm(c.name).replace(/ demo$/, '') === k) || all.find((c) => Object.values(c.handles || {}).some((h) => handleKey(h) === handleKey(name))) || null;
}
const nid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function analyzePosts(clean, ctx, warnings) {
  const { state, cutDate, createCreators = true } = ctx;
  if (!cutDate && clean.some((r) => !r.fecha_captura)) warnings.push('Hay filas sin fecha de captura y no se indicó la fecha de corte del reporte.');
  const latest = latestByPost(state.post_metrics);
  const byKey = new Map(state.posts.map((p) => [p.dedupe_key, p]));
  const newAccounts = [], newCreators = [], newPosts = [], newMetrics = [], duplicates = [], unmatchedUnits = new Set();
  const seenInFile = new Set();
  for (const r of clean) {
    const key = r.id_publicacion ? `${r.plataforma}|${r.id_publicacion}` : r.url ? `${r.plataforma}|${r.url}` : `${r.plataforma}|${handleKey(r.cuenta)}|${r.fecha_publicacion}|${norm(r.titulo)}`;
    const captured = r.fecha_captura || cutDate || null;
    if (!captured) { duplicates.push({ line: r._line, reason: 'sin fecha de captura', skip: true }); continue; }
    if (captured < r.fecha_publicacion) warnings.push(`Fila ${r._line}: la fecha de captura es anterior a la publicación.`);
    const fileKey = `${key}|${captured}`;
    if (seenInFile.has(fileKey)) { duplicates.push({ line: r._line, reason: 'repetida dentro del archivo' }); continue; }
    seenInFile.add(fileKey);

    let acc = findAccount(state, r.plataforma, r.cuenta, newAccounts);
    if (!acc) { acc = { id: nid('acc'), platform: r.plataforma, handle: r.cuenta, owner_type: 'institucional', unit_id: null, creator_id: null, external_id: null, api_enabled: false, source: 'import' }; newAccounts.push(acc); }
    let creator = findCreator(state, r.creador, newCreators);
    if (r.creador && !creator && createCreators) { creator = { id: nid('cr'), name: r.creador, photo_url: null, handles: {}, links: {}, active: true, source: 'import' }; newCreators.push(creator); }
    let unit = findUnit(state, r.unidad)?.id || null;
    if (r.unidad && !unit) unmatchedUnits.add(r.unidad);
    if (!unit && creator) unit = creatorUnitAt(state, creator.id, r.fecha_publicacion);
    if (!unit) unit = acc.unit_id;
    const campaign = r.campana ? state.campaigns.find((c) => norm(c.name) === norm(r.campana)) : null;

    let post = byKey.get(key) || newPosts.find((p) => p.dedupe_key === key);
    let isNewPost = false;
    if (!post) {
      isNewPost = true;
      post = { id: nid('p'), external_id: r.id_publicacion, url: r.url, platform: r.plataforma, account_id: acc.id, creator_id: creator?.id || null,
        unit_id: unit, campaign_id: campaign?.id || null, published_at: r.fecha_publicacion, published_time: r.hora_publicacion || null, title: shortTitle(r.titulo) || shortTitle(r.texto) || '(sin título)', topic: r.tema, objective: r.objetivo, funnel_stage: parseFunnel(r.etapa_embudo) ?? null,
        format: parseFormat(r.formato, r.plataforma), duration_s: r.duracion_s ? r.duracion_s : null, thumbnail_url: r.miniatura && /^https?:\/\//.test(r.miniatura) ? r.miniatura : null, source: 'import', dedupe_key: key };
      newPosts.push(post);
    }
    const existingSameDate = state.post_metrics.find((m) => m.post_id === post.id && m.captured_at === captured);
    if (existingSameDate) { duplicates.push({ line: r._line, reason: `ya existe una captura del ${captured} para esta publicación` }); continue; }
    const prev = latest.get(post.id);
    if (prev && prev.captured_at > captured) warnings.push(`Fila ${r._line}: es una captura más antigua que la ya guardada (${prev.captured_at}); se conserva como histórico y no reemplaza la vigente.`);
    newMetrics.push({ id: nid('pm'), post_id: post.id, captured_at: captured,
      reach: r.alcance, impressions: r.impresiones, views: r.reproducciones, views_3s: r.reproducciones_3s, avg_watch_s: r.tiempo_promedio_s,
      total_watch_s: r.tiempo_total_s, completion_rate: r.porcentaje_finalizacion, likes: r.me_gusta, comments: r.comentarios, shares: r.compartidos,
      saves: r.guardados, profile_visits: r.visitas_perfil, clicks: r.clics, leads: r.leads, conversions: r.conversiones, follows: r.nuevos_seguidores ?? null, reach_paid: r.alcance_pagado ?? null, views_paid: r.reproducciones_pagadas ?? null,
      source: 'import', validation: 'validado', _newPost: isNewPost });
  }
  if (unmatchedUnits.size) warnings.push(`Unidades no registradas (las publicaciones quedan sin unidad o con la del creador): ${[...unmatchedUnits].join(', ')}. Créelas en Configuración y vuelva a importar si desea asignarlas.`);
  if (newAccounts.length) warnings.push(`Se crearán ${newAccounts.length} cuenta(s) nueva(s) como institucionales: ${newAccounts.map((a) => `${a.handle} (${a.platform})`).join(', ')}. Puede cambiar su tipo en Configuración.`);
  if (newCreators.length) warnings.push(`Se crearán ${newCreators.length} creador(es) nuevo(s): ${newCreators.map((c) => c.name).join(', ')}.`);
  const nullCols = ['alcance', 'reproducciones', 'guardados', 'clics'].filter((f) => clean.length && clean.every((r) => r[f] === null));
  if (nullCols.length) warnings.push(`Columnas sin datos en todo el archivo: ${nullCols.join(', ')}. Se guardarán como "No disponible", no como cero.`);
  return { plan: { accounts: newAccounts, creators: newCreators, posts: newPosts, post_metrics: newMetrics }, duplicates,
    summary: { 'Publicaciones nuevas': newPosts.length, 'Capturas de métricas nuevas': newMetrics.length, 'Capturas nuevas de publicaciones existentes': newMetrics.filter((m) => !m._newPost).length, 'Duplicados omitidos': duplicates.length } };
}

function analyzeSnapshots(clean, ctx, warnings) {
  const { state } = ctx;
  const newAccounts = [], snaps = [], duplicates = [], conflicts = [];
  const seen = new Set();
  for (const r of clean) {
    let acc = findAccount(state, r.plataforma, r.cuenta, newAccounts);
    if (!acc) { acc = { id: nid('acc'), platform: r.plataforma, handle: r.cuenta, owner_type: 'institucional', unit_id: guessUnit(state, r.cuenta), creator_id: null, external_id: null, api_enabled: false, source: 'import' }; newAccounts.push(acc); }
    const k = `${acc.id}|${r.fecha}`;
    if (seen.has(k)) { duplicates.push({ line: r._line, reason: 'repetida dentro del archivo' }); continue; }
    seen.add(k);
    const ex = state.account_snapshots.find((s) => s.account_id === acc.id && s.date === r.fecha);
    if (ex) {
      if (ex.followers !== r.seguidores && r.seguidores !== null) conflicts.push({ line: r._line, msg: `${acc.handle} ${r.fecha}: el archivo dice ${r.seguidores} y ya existe ${ex.followers} (${ex.source}). Se conserva el valor original.` });
      duplicates.push({ line: r._line, reason: 'fecha ya registrada para la cuenta' }); continue;
    }
    if (r.seguidores === null && r.ganados === null) warnings.push(`Fila ${r._line}: sin seguidores ni ganados; se guarda solo con las demás métricas.`);
    snaps.push({ id: nid('s'), account_id: acc.id, date: r.fecha, followers: r.seguidores, gained: r.ganados, lost: r.perdidos,
      profile_visits: r.visitas_perfil, website_clicks: r.clics_web, account_reach: r.alcance_cuenta, reach_followers: r.alcance_seguidores ?? null, reach_non_followers: r.alcance_no_seguidores ?? null, contact_clicks: r.clics_contacto ?? null, leads: null, source: 'import', validation: 'validado' });
  }
  // Coherencia: seguidores finales - iniciales vs ganados - perdidos
  const byAcc = new Map();
  for (const s of [...state.account_snapshots, ...snaps]) { if (!byAcc.has(s.account_id)) byAcc.set(s.account_id, []); byAcc.get(s.account_id).push(s); }
  for (const s of snaps) {
    const prev = byAcc.get(s.account_id).filter((x) => x.date < s.date && x.followers !== null).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (prev && s.followers !== null && s.gained !== null && s.lost !== null) {
      const gap = (s.followers - prev.followers) - (s.gained - s.lost);
      if (Math.abs(gap) > Math.max(50, prev.followers * 0.01)) warnings.push(`${s.date}: la variación de seguidores (${s.followers - prev.followers}) no coincide con ganados − perdidos (${s.gained - s.lost}). Revise el reporte; es común cuando la plataforma recalcula cuentas eliminadas.`);
    }
  }
  if (conflicts.length) warnings.push(...conflicts.map((c) => `Fila ${c.line}: ${c.msg}`));
  if (newAccounts.length) warnings.push(`Se crearán ${newAccounts.length} cuenta(s) nueva(s): ${newAccounts.map((a) => `${a.handle} (${a.platform})`).join(', ')}.`);
  return { plan: { accounts: newAccounts, account_snapshots: snaps }, duplicates,
    summary: { 'Registros de seguidores nuevos': snaps.length, 'Cuentas nuevas': newAccounts.length, 'Duplicados omitidos': duplicates.length, 'Conflictos (se conserva el original)': conflicts.length } };
}

function analyzeCreators(clean, ctx, warnings) {
  const { state } = ctx;
  const creators = [], assignments = [], duplicates = [];
  for (const r of clean) {
    if (findCreator(state, r.nombre, creators)) { duplicates.push({ line: r._line, reason: 'creador ya registrado' }); continue; }
    const c = { id: nid('cr'), name: r.nombre, photo_url: r.foto_url, handles: Object.fromEntries(['instagram', 'tiktok', 'facebook'].filter((k) => r[k]).map((k) => [k, r[k]])), links: {}, active: true, source: 'import' };
    creators.push(c);
    const u = findUnit(state, r.unidad);
    if (r.unidad && !u) warnings.push(`Fila ${r._line}: unidad "${r.unidad}" no registrada; el creador queda sin unidad.`);
    if (u) assignments.push({ id: nid('as'), creator_id: c.id, unit_id: u.id, start_date: r.fecha_inicio || '2000-01-01', end_date: null, source: 'import' });
  }
  return { plan: { creators, creator_assignments: assignments }, duplicates, summary: { 'Creadores nuevos': creators.length, 'Asignaciones a unidades': assignments.length, 'Duplicados omitidos': duplicates.length } };
}

const DIMS = { pais: 'pais', country: 'pais', provincia: 'provincia', region: 'provincia', ciudad: 'ciudad', city: 'ciudad', edad: 'edad', age: 'edad', genero: 'genero', gender: 'genero', sexo: 'genero', edad_genero: 'edad_genero' };
const AUD = { seguidores: 'seguidores', followers: 'seguidores', alcanzada: 'alcanzada', alcance: 'alcanzada', reached: 'alcanzada', interaccion: 'interaccion', engaged: 'interaccion' };
function analyzeAudiences(clean, ctx, warnings) {
  const { state } = ctx;
  const rows = [], duplicates = [], newAccounts = [];
  const seen = new Set();
  for (const r of clean) {
    const dim = DIMS[norm(r.dimension).replace(/ /g, '_')]; const at = AUD[norm(r.tipo_audiencia).split(' ')[0]];
    if (!dim || !at) { warnings.push(`Fila ${r._line}: dimensión o tipo de audiencia no reconocido (${r.dimension} / ${r.tipo_audiencia}); fila omitida.`); continue; }
    let acc = findAccount(state, r.plataforma, r.cuenta, newAccounts);
    if (!acc) { acc = { id: nid('acc'), platform: r.plataforma, handle: r.cuenta, owner_type: 'institucional', unit_id: null, creator_id: null, external_id: null, api_enabled: false, source: 'import' }; newAccounts.push(acc); }
    const k = `${acc.id}|${r.fecha}|${at}|${dim}|${norm(r.valor)}`;
    if (seen.has(k) || state.audiences.some((a) => a.account_id === acc.id && a.date === r.fecha && a.audience_type === at && a.dimension === dim && norm(a.key) === norm(r.valor))) { duplicates.push({ line: r._line, reason: 'ya registrado' }); continue; }
    seen.add(k);
    rows.push({ id: nid('au'), account_id: acc.id, date: r.fecha, audience_type: at, dimension: dim, key: r.valor, value_pct: r.porcentaje, source: 'import' });
  }
  const sums = new Map();
  for (const a of rows) { const k = `${a.account_id}|${a.date}|${a.audience_type}|${a.dimension}`; sums.set(k, (sums.get(k) || 0) + (a.value_pct || 0)); }
  for (const [k, v] of sums) if (v > 101) warnings.push(`La distribución ${k.split('|').slice(1).join(' / ')} suma ${v.toFixed(1)} %: revise si hay valores repetidos.`);
  return { plan: { accounts: newAccounts, audiences: rows }, duplicates, summary: { 'Filas de audiencia nuevas': rows.length, 'Duplicados omitidos': duplicates.length } };
}

function analyzeCampaigns(clean, ctx, warnings) {
  const { state } = ctx;
  const campaigns = [], duplicates = [];
  for (const r of clean) {
    if (state.campaigns.some((c) => norm(c.name) === norm(r.nombre) && c.start_date === r.fecha_inicio)) { duplicates.push({ line: r._line, reason: 'campaña ya registrada' }); continue; }
    if (r.fecha_fin < r.fecha_inicio) { warnings.push(`Fila ${r._line}: la fecha de fin es anterior a la de inicio; fila omitida.`); continue; }
    const creatorIds = String(r.creadores || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean).map((n) => findCreator(state, n)?.id).filter(Boolean);
    campaigns.push({ id: nid('cmp'), name: r.nombre, objective: r.objetivo, unit_id: findUnit(state, r.unidad)?.id || null, start_date: r.fecha_inicio, end_date: r.fecha_fin,
      platforms: String(r.plataformas || '').split(/[;,]/).map(parsePlatform).filter(Boolean), investment: r.inversion, success_kpis: r.indicadores, creator_ids: creatorIds, source: 'import' });
  }
  return { plan: { campaigns }, duplicates, summary: { 'Campañas nuevas': campaigns.length, 'Duplicados omitidos': duplicates.length } };
}

/** Prepara el registro de importación y quita campos internos. */
export function commitPlan(result, ctx) {
  const importId = (globalThis.crypto?.randomUUID?.() || nid('imp'));
  const rec = { id: importId, created_at: new Date().toISOString(), user_name: ctx.user?.name || null, dataset: result.dataset,
    platform: ctx.platform || null, period_from: ctx.periodFrom || null, period_to: ctx.periodTo || ctx.cutDate || null,
    source_id: /\.csv$/i.test(ctx.fileName || '') ? 'import_csv' : 'import_xlsx', source: 'import', file_name: ctx.fileName || null,
    status: result.errors.length || result.warnings.length ? 'con_advertencias' : 'validado',
    rows_total: result.total, rows_ok: Object.values(result.plan).reduce((s, a) => s + a.length, 0), rows_duplicated: result.duplicates.length, rows_error: result.errors.length, rows_skipped: 0,
    column_mapping: ctx.mapping, raw_rows: ctx.rawRows || null, notes: result.warnings.slice(0, 20).join(' | ') || null };
  const plan = {};
  for (const [c, rows] of Object.entries(result.plan)) plan[c] = rows.map(({ _newPost, _line, _raw, ...r }) => ({ ...r, ...(['posts', 'post_metrics', 'account_snapshots', 'audiences'].includes(c) ? { import_id: importId } : {}) }));
  return { importRecord: rec, plan };
}
