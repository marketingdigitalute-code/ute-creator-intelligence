// Cuentas agrupadas por facultad y redes que vienen marcadas al planificar (lógica pura, sin pantalla).
const NETS = ['instagram', 'tiktok', 'facebook'];
const MAIN = ['instagram', 'facebook', 'tiktok']; // la principal es, si se puede, una red que ARTI publica sola
export const DEFAULT_NETS = ['instagram', 'tiktok'];
const by = (order) => (a, b) => order.indexOf(a.platform) - order.indexOf(b.platform);
const TYPE = { institucional: 0, facultad: 1 };
const shortName = (u) => (u.type === 'institucional' ? 'UTE oficial' : (u.name || '').replace(' (DEMO)', '').replace(/^Facultad (de )?/, ''));

/** [{ id, name, accs }]: una entrada por facultad o sede, con sus cuentas en el orden Instagram, TikTok, Facebook. */
export function groupAccounts(accs, units) {
  const out = units.map((u) => ({ id: u.id, name: shortName(u), type: TYPE[u.type] ?? 2, accs: accs.filter((a) => a.unit_id === u.id).sort(by(NETS)) }));
  const loose = accs.filter((a) => !units.some((u) => u.id === a.unit_id)); if (loose.length) out.push({ id: '-', name: 'Sin facultad', type: 3, accs: loose.sort(by(NETS)) });
  return out.filter((g) => g.accs.length).sort((a, b) => a.type - b.type || a.name.localeCompare(b.name, 'es'));
}
/** Una cuenta por cada red pedida. Si la facultad no tiene ninguna de esas redes, la primera que tenga. */
export function pickNets(group, nets = DEFAULT_NETS) {
  const xs = nets.map((p) => group.accs.find((a) => a.platform === p)).filter(Boolean);
  return (xs.length ? xs : group.accs.slice(0, 1)).map((a) => a.id);
}
/** Facultad con la que se abre una pieza nueva: la del filtro, la única que hay o la que más planifica ese creador. '' = que la elija. */
export function defaultGroup(groups, { accountId, unitId, creatorId, lastId, plan = [] } = {}) {
  const of = (id) => groups.find((g) => g.accs.some((a) => a.id === id))?.id;
  if (of(accountId)) return of(accountId);
  if (groups.some((g) => g.id === unitId)) return unitId;
  if (groups.length === 1) return groups[0].id;
  if (groups.some((g) => g.id === lastId)) return lastId;
  const n = new Map(); if (creatorId) for (const r of plan) if (r.creator_id === creatorId) { const g = of(r.account_id); if (g) n.set(g, (n.get(g) || 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}
/** TikTok no recibe historias. Una pieza que ya estaba ahí no se quita sola. */
export const blocked = (acc, format, kept = []) => acc.platform === 'tiktok' && format === 'historia' && !kept.includes(acc.id);
/** Cuenta principal entre las marcadas: se conserva la que ya era; si no, la de la facultad elegida. */
export function mainOf(accs, on, current, groupAccs = []) {
  if (on.includes(current)) return current;
  const xs = accs.filter((a) => on.includes(a.id)).sort(by(MAIN)); const mine = xs.find((a) => groupAccs.some((g) => g.id === a.id));
  return (mine || xs[0])?.id || '';
}
