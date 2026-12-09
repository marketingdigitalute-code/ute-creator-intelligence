// Pruebas automáticas: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/core/metrics.js';
import * as A from '../js/core/analytics.js';
import { buildDemo } from '../js/core/demo.js';
import { generateInsights } from '../js/core/insights.js';
import { autoMap, analyze, commitPlan, parseNum, parseDate, detectDateOrder } from '../js/import/importer.js';

const F = { platform: 'all', unit: 'all', creator: 'all' };
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------------- Cálculos ----------------
test('crecimiento neto y porcentual con las fórmulas pedidas', () => {
  const g = M.growth({ start: 1000, end: 1150, gained: 200, lost: 50 });
  assert.equal(g.net, 150); assert.equal(g.pct, 15); assert.equal(g.gap, 0);
  const g2 = M.growth({ start: null, end: 1150, gained: 200, lost: null });
  assert.equal(g2.net, null); assert.equal(g2.pct, null);
});

test('engagement por alcance: (likes+comentarios+compartidos+guardados)/alcance, sin reproducciones', () => {
  const m = { likes: 80, comments: 10, shares: 6, saves: 4, reach: 2000, views: 99999 };
  assert.equal(M.interactionsOf(m).value, 100);
  assert.equal(M.erReach(m), 5);
});

test('engagement agregado ponderado y solo con publicaciones que tienen ambos datos', () => {
  const r = M.aggregateErReach([{ likes: 10, comments: 0, shares: 0, saves: 0, reach: 100 }, { likes: 30, comments: 0, shares: 0, saves: 0, reach: 900 }, { likes: 50, reach: null }]);
  assert.equal(r.value, 4); assert.equal(r.n, 2); assert.equal(r.total, 3);
});

test('null (no disponible) no se convierte en cero; cero real se conserva', () => {
  assert.equal(M.sumN([null, null]).value, null);
  assert.equal(M.sumN([0, null]).value, 0);
  assert.equal(M.interactionsOf({ likes: null, comments: null, shares: null, saves: null }).value, null);
  const p = M.interactionsOf({ likes: 5, comments: null, shares: 0, saves: null });
  assert.equal(p.value, 5); assert.equal(p.partial, true);
  assert.equal(M.fmt(null), 'No disponible'); assert.equal(M.fmt(0), '0');
});

test('variación vs periodo anterior', () => {
  const d = M.delta(850000, 620000);
  assert.equal(d.abs, 230000); assert.equal(Math.round(d.pct * 10) / 10, 37.1); assert.equal(d.trend, 'up');
  assert.equal(M.delta(5, 0).pct, null);
});

test('periodos: presets y periodo anterior', () => {
  const p = M.resolvePeriod('3m', '2026-11-30');
  assert.deepEqual([p.from, p.to], ['2026-09-01', '2026-11-30']);
  const prev = M.previousPeriod(p);
  assert.deepEqual([prev.from, prev.to], ['2026-06-01', '2026-08-31']);
  const mid = M.previousPeriod({ from: '2026-12-01', to: '2026-12-06' });
  assert.deepEqual([mid.from, mid.to], ['2026-11-01', '2026-11-06']);
  const y = M.yearAgo(p); assert.equal(y.from, '2025-09-01');
  assert.deepEqual(M.monthsIn(p), ['2026-09', '2026-10', '2026-11']);
});

test('crecimiento de cuenta desde snapshots (acumulados, no se suman)', () => {
  const snaps = [{ date: '2026-08-31', followers: 1000 }, { date: '2026-09-30', followers: 1100, gained: 130, lost: 30 },
    { date: '2026-10-31', followers: 1180, gained: 100, lost: 20 }];
  const g = M.accountGrowth(snaps, { from: '2026-09-01', to: '2026-10-31' });
  assert.equal(g.start, 1000); assert.equal(g.end, 1180); assert.equal(g.gained, 230); assert.equal(g.net, 180); assert.equal(g.pct, 18);
});

test('última captura por publicación prevalece', () => {
  const map = M.latestByPost([{ post_id: 'a', captured_at: '2026-01-10', reach: 5 }, { post_id: 'a', captured_at: '2026-02-10', reach: 9 }]);
  assert.equal(map.get('a').reach, 9);
});

// ---------------- Datos DEMO y analítica ----------------
const demo = buildDemo();
const enriched = A.enrichPosts(demo);
const P = M.resolvePeriod('3m', '2026-11-30');

test('DEMO: todo marcado como demo', () => {
  for (const c of ['posts', 'post_metrics', 'account_snapshots', 'audiences', 'units', 'creators']) assert.ok(demo[c].every((r) => r.source === 'demo'), c);
});

test('filtros: plataforma, unidad y creador reducen el conjunto correctamente', () => {
  const all = A.filterPosts(enriched, F, P);
  const ig = A.filterPosts(enriched, { ...F, platform: 'instagram' }, P);
  const c1 = A.filterPosts(enriched, { ...F, creator: 'c1' }, P);
  assert.ok(ig.length < all.length && ig.every((x) => x.platform === 'instagram'));
  assert.ok(c1.every((x) => x.creator_id === 'c1'));
  assert.ok(all.every((x) => x.published_at >= P.from && x.published_at <= P.to));
});

test('comunidad: cuentas de creadores nunca se suman a las institucionales', () => {
  const inst = A.communityStats(demo, F, P, 'institucional');
  assert.ok(inst.rows.every((r) => r.account.owner_type === 'institucional'));
  const sumEnd = inst.rows.reduce((s, r) => s + r.end, 0);
  assert.equal(inst.total.end, sumEnd);
});

test('reasignación de creador conserva la unidad histórica de sus publicaciones', () => {
  const before = demo.posts.filter((p) => p.creator_id === 'c6' && p.published_at < '2026-03-01');
  const after = demo.posts.filter((p) => p.creator_id === 'c6' && p.published_at >= '2026-03-01');
  assert.ok(before.length && after.length);
  assert.ok(before.every((p) => p.unit_id === 'u_ing')); assert.ok(after.every((p) => p.unit_id === 'u_ec'));
  assert.equal(A.creatorUnitAt(demo, 'c6', '2026-01-15'), 'u_ing'); assert.equal(A.creatorUnitAt(demo, 'c6', '2026-06-15'), 'u_ec');
});

test('rankings ordenados y sin valores no disponibles', () => {
  for (const k of Object.keys(A.RANKINGS)) {
    const t = A.topN(A.filterPosts(enriched, F, P), k);
    const g = A.RANKINGS[k].get;
    for (let i = 1; i < t.length; i++) assert.ok(g(t[i - 1]) >= g(t[i]));
    assert.ok(t.every((x) => M.isNum(g(x))));
  }
});

test('insights: muestra insuficiente no genera hallazgos', () => {
  const ins = generateInsights(demo, { ...F, creator: 'c4' }, M.resolvePeriod('mes_anterior', '2026-11-30'), enriched);
  assert.ok(ins.some((i) => i.type === 'aviso'));
  assert.ok(!ins.some((i) => i.type === 'hallazgo'));
});

test('campaña antes/después compara ventanas de igual duración', () => {
  const r = A.campaignBeforeAfter(demo, enriched, demo.campaigns[0], 30);
  assert.equal(M.daysBetween(r.before.from, r.before.to), M.daysBetween(r.after.from, r.after.to));
  assert.ok(r.rows.find((x) => x.key === 'reach'));
});

// ---------------- Importación ----------------
test('números: vacío es null, cero es cero, formatos es/en', () => {
  assert.equal(parseNum(''), null); assert.equal(parseNum('0'), 0); assert.equal(parseNum('1.234'), 1234);
  assert.equal(parseNum('1,234'), 1234); assert.equal(parseNum('1.234,5'), 1234.5); assert.equal(parseNum('12,5 %'), 12.5);
  assert.ok(Number.isNaN(parseNum('abc')));
});
test('fechas: ISO, dd/mm, mm/dd detectado, serial Excel e inválidas', () => {
  assert.equal(parseDate('2026-11-03'), '2026-11-03'); assert.equal(parseDate('03/11/2026'), '2026-11-03');
  assert.equal(detectDateOrder(['11/25/2026', '11/03/2026']).order, 'mdy'); assert.equal(parseDate('11/25/2026', 'mdy'), '2026-11-25');
  assert.equal(parseDate(46329), '2026-11-03'); assert.equal(parseDate('31/02/2026'), undefined);
});

const headers = ['Plataforma', 'Cuenta', 'Post ID', 'Hora de publicación', 'Título', 'Creador', 'Formato', 'Alcance', 'Reproducciones', 'Me gusta', 'Comentarios', 'Compartidos', 'Guardados'];
const rows = [
  { Plataforma: 'Instagram', Cuenta: '@ute.demo', 'Post ID': 'X1', 'Hora de publicación': '2026-11-02', 'Título': 'Prueba 1', Creador: 'Valentina Ríos', Formato: 'Reel', Alcance: '1.500', Reproducciones: '3000', 'Me gusta': '100', Comentarios: '0', Compartidos: '', Guardados: '5' },
  { Plataforma: 'tiktok', Cuenta: '@nueva.cuenta', 'Post ID': 'X2', 'Hora de publicación': '2026-11-04', 'Título': 'Prueba 2', Creador: 'Persona Nueva', Formato: 'video', Alcance: '800', Reproducciones: '1200', 'Me gusta': '50', Comentarios: '3', Compartidos: '2', Guardados: '1' },
  { Plataforma: 'tiktok', Cuenta: '@nueva.cuenta', 'Post ID': 'X2', 'Hora de publicación': '2026-11-04', 'Título': 'Prueba 2', Creador: 'Persona Nueva', Formato: 'video', Alcance: '800', Reproducciones: '1200', 'Me gusta': '50', Comentarios: '3', Compartidos: '2', Guardados: '1' },
  { Plataforma: 'myspace', Cuenta: '@x', 'Post ID': 'X3', 'Hora de publicación': 'ayer', 'Título': 'Mala', Alcance: '-4' },
];

test('importación: mapeo automático de columnas típicas', () => {
  const map = autoMap(headers, 'publicaciones');
  assert.equal(map.id_publicacion, 'Post ID'); assert.equal(map.fecha_publicacion, 'Hora de publicación');
  assert.equal(map.alcance, 'Alcance'); assert.equal(map.me_gusta, 'Me gusta'); assert.equal(map.guardados, 'Guardados');
});

test('importación: validación, duplicados, entidades nuevas y vacíos como null', () => {
  const st = clone(demo);
  const map = autoMap(headers, 'publicaciones');
  const res = analyze(rows, { dataset: 'publicaciones', mapping: map, state: st, cutDate: '2026-12-01' });
  assert.equal(res.ok, true);
  assert.equal(res.errors.length, 1); // fila myspace
  assert.equal(res.duplicates.length, 1); // X2 repetida
  assert.equal(res.plan.posts.length, 2);
  assert.equal(res.plan.accounts.length, 1); // @nueva.cuenta
  assert.equal(res.plan.creators.length, 1); // Persona Nueva (Valentina se reconoce sin "(DEMO)")
  const m1 = res.plan.post_metrics.find((m) => m.reach === 1500);
  assert.equal(m1.shares, null); assert.equal(m1.comments, 0);
  // unidad tomada del historial del creador
  assert.equal(res.plan.posts[0].unit_id, 'u_ing');
  // Reimportar el mismo archivo después de guardar => todo duplicado
  const { plan, importRecord } = commitPlan(res, { mapping: map, fileName: 'x.xlsx', cutDate: '2026-12-01' });
  for (const [c, r] of Object.entries(plan)) st[c] = st[c].concat(r);
  st.imports.push(importRecord);
  const again = analyze(rows, { dataset: 'publicaciones', mapping: map, state: st, cutDate: '2026-12-01' });
  assert.equal(again.plan.posts.length, 0); assert.equal(again.plan.post_metrics.length, 0);
  // Nueva fecha de corte => nueva captura (histórico), sin duplicar la publicación
  const later = analyze(rows, { dataset: 'publicaciones', mapping: map, state: st, cutDate: '2026-12-15' });
  assert.equal(later.plan.posts.length, 0); assert.equal(later.plan.post_metrics.length, 2);
  assert.ok(plan.post_metrics.every((m) => m.import_id === importRecord.id && !('_newPost' in m)));
});

test('importación de seguidores: no sobrescribe y reporta conflictos', () => {
  const st = clone(demo);
  const rs = [{ plataforma: 'instagram', cuenta: '@ute.demo', fecha: '2026-11-30', seguidores: 1 }, { plataforma: 'instagram', cuenta: '@ute.demo', fecha: '2026-12-31', seguidores: 200000, ganados: 10, perdidos: 2 }];
  const res = analyze(rs, { dataset: 'seguidores', mapping: autoMap(Object.keys(rs[1]), 'seguidores'), state: st });
  assert.equal(res.plan.account_snapshots.length, 1);
  assert.equal(res.duplicates.length, 1);
  assert.ok(res.warnings.some((w) => /conserva el valor original/.test(w)));
  assert.ok(res.warnings.some((w) => /no coincide/.test(w)));
});

// ---- Hora de publicación y rendimiento frente a la propia cuenta ----
import { parseTime } from '../js/import/importer.js';
test('parseTime: formatos de hora', () => {
  assert.equal(parseTime('03/11/2026 14:30'), '14:30');
  assert.equal(parseTime('2026-11-03T08:05:00'), '08:05');
  assert.equal(parseTime('7:15 PM'), '19:15');
  assert.equal(parseTime('12:00 a. m.'), '00:00');
  assert.equal(parseTime('2026-11-03'), null);
  assert.equal(parseTime(45000.75), '18:00');
  assert.equal(parseTime(''), null);
});
test('Rendimiento vs cuenta: índice = alcance / mediana de su cuenta; sin referencia con <5 publicaciones', () => {
  const xs = enriched.filter((x) => x.perf && x.perf !== 'reciente');
  assert.ok(xs.length > 100);
  const base = A.accountBaselines(enriched);
  for (const x of xs.slice(0, 50)) {
    assert.ok(Math.abs(x.idx - x.m.reach / x.base) < 1e-9);
    // La base nunca usa publicaciones posteriores: con ventana, son las previas de 180 días
    if (x.baseWin === 'ventana') { const prior = enriched.filter((y) => A.baseKey(y) === A.baseKey(x) && y.published_at < x.published_at && y.published_at >= M.addDays(x.published_at, -A.WINDOW_DAYS) && typeof y.m.reach === 'number'); assert.equal(prior.length, x.baseN); }
    else assert.equal(x.base, base.get(A.baseKey(x)).reach_med);
  }
  const tiny = A.enrichPosts({ ...demo, posts: demo.posts.slice(0, 1) });
  assert.equal(tiny[0].perf, null);
});
test('Mejor horario: celdas con menos de 5 publicaciones quedan vacías', () => {
  const mx = A.scheduleMatrix(enriched);
  for (const row of mx) for (const c of row) assert.ok(c.n >= 5 ? c.med !== null : c.med === null);
});
