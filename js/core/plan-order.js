// Orden dentro del día y publicaciones multicuenta del plan de contenido (lógica pura, sin pantalla).
// Una publicación multicuenta son varias filas de content_plan (una por cuenta) unidas por multi_id:
// así el cumplimiento se mide por separado en cada cuenta, aunque en pantalla se vea una sola pieza.

/** Orden del calendario: fecha, luego el orden puesto a mano y, si no hay, la hora. */
export function byPlan(a, b) {
  return a.planned_date.localeCompare(b.planned_date)
    || (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9)
    || (a.planned_time || '99').localeCompare(b.planned_time || '99');
}

/** Todas las filas de la misma publicación (incluida ella). */
export const siblings = (all, r) => (r.multi_id ? all.filter((x) => x.multi_id === r.multi_id) : [r]);

/** Junta las réplicas: devuelve una pieza por publicación, con todas sus filas en _rows. */
export function collapse(rows) {
  const out = [], seen = new Map();
  for (const r of rows) {
    const g = r.multi_id && seen.get(r.multi_id);
    if (g) { g._rows.push(r); continue; }
    const c = { ...r, _rows: [r] }; out.push(c); if (r.multi_id) seen.set(r.multi_id, c);
  }
  return out;
}

/** Cambios necesarios para soltar una pieza en un día, antes de otra (o al final si beforeId es null).
 *  dayRows: lo que se ve ese día. Devuelve solo las filas que cambian: [{ id, planned_date?, sort_order? }]. */
export function placeInDay(all, dayRows, movedId, date, beforeId = null) {
  const moved = all.find((r) => r.id === movedId); if (!moved || beforeId === movedId) return [];
  const mv = siblings(all, moved); const mvIds = new Set(mv.map((r) => r.id));
  const day = collapse([...dayRows].sort(byPlan).filter((r) => !mvIds.has(r.id)));
  const at = beforeId ? day.findIndex((g) => g._rows.some((r) => r.id === beforeId)) : -1;
  day.splice(at < 0 ? day.length : at, 0, { ...moved, _rows: mv });
  const out = [];
  day.forEach((g, i) => { for (const r of g._rows.flatMap((x) => siblings(all, x))) {
    const p = {}; if (mvIds.has(r.id) && r.planned_date !== date) p.planned_date = date;
    if (r.sort_order !== i + 1) p.sort_order = i + 1;
    if (Object.keys(p).length) out.push({ id: r.id, ...p });
  } });
  return [...new Map(out.map((p) => [p.id, p])).values()];
}

/** Formato equivalente en la otra red: el video vertical es Reel en Instagram/Facebook y TikTok en TikTok. */
export function formatFor(platform, format) {
  if (platform === 'tiktok') return ['reel', 'video'].includes(format) ? 'tiktok' : format;
  return format === 'tiktok' ? 'reel' : format;
}
