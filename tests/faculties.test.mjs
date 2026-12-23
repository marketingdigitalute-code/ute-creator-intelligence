import test from 'node:test';
import assert from 'node:assert/strict';
import { toggleUnit, assignSlots, facultyImpact, changeOf, leaderOf, contentStats } from '../js/core/faculties.js';
import { enrichPosts } from '../js/core/analytics.js';
import { buildDemo } from '../js/core/demo.js';

const demo = buildDemo(), enriched = enrichPosts(demo);
const p = { from: '2026-11-01', to: '2026-11-30' }, prev = { from: '2026-10-01', to: '2026-10-31' };
const run = (accs = demo.accounts) => facultyImpact({ units: demo.units, accs, snapshots: demo.account_snapshots, enriched, p, prev, months: [prev, p] });

test('selección: máximo 4 facultades, la quinta no entra y se puede quitar', () => {
  let s = []; for (const id of ['a', 'b', 'c', 'd', 'e']) s = toggleUnit(s, id);
  assert.deepEqual(s, ['a', 'b', 'c', 'd']);
  assert.deepEqual(toggleUnit(s, 'b'), ['a', 'c', 'd']);
});
test('el color de una facultad no cambia al quitar otra', () => {
  const a = assignSlots({}, ['a', 'b', 'c']), b = assignSlots(a, ['b', 'c']);
  assert.deepEqual(b, { b: 1, c: 2 });
  assert.deepEqual(assignSlots(b, ['b', 'c', 'x']), { b: 1, c: 2, x: 0 });
});
test('el total de la facultad es la suma de todas sus redes', () => {
  for (const r of run()) for (const k of ['n', 'reach', 'inter', 'fol']) {
    const parts = Object.values(r.byPlat).map((x) => x[k]).filter((v) => v !== null);
    assert.equal(r[k] ?? 0, parts.reduce((a, b) => a + b, 0), `${r.unit.id} ${k}`);
  }
});
test('todas las publicaciones de cuentas quedan en una sola facultad y el filtro de red acota', () => {
  const inP = enriched.filter((x) => x.published_at >= p.from && x.published_at <= p.to);
  assert.equal(run().reduce((t, r) => t + r.n, 0), inP.length);
  const fb = run(demo.accounts.filter((a) => a.platform === 'facebook'));
  assert.equal(fb.reduce((t, r) => t + r.n, 0), inP.filter((x) => x.platform === 'facebook').length);
  assert.ok(fb.every((r) => Object.keys(r.byPlat).every((k) => k === 'facebook')));
});
test('sin dato queda null, no cero; el cero real se conserva', () => {
  const s = contentStats([{ m: {}, interactions: null }]);
  assert.equal(s.reach, null); assert.equal(s.inter, null); assert.equal(s.er, null); assert.equal(s.n, 1);
  assert.equal(contentStats([{ m: { reach: 0 }, interactions: 0 }]).reach, 0);
});
test('variación solo con 3 publicaciones en ambos periodos; empate no tiene líder', () => {
  assert.equal(changeOf({ n: 2, reach: 10, prev: { n: 5, reach: 5 } }, 'reach'), null);
  assert.equal(changeOf({ n: 3, reach: 10, prev: { n: 3, reach: 5 } }, 'reach'), 100);
  const u = (id, v) => ({ unit: { id }, v });
  assert.equal(leaderOf([u('a', 5), u('b', 5)], 'v'), null);
  assert.equal(leaderOf([u('a', 5), u('b', 7), u('c', null)], 'v'), 'b');
});
