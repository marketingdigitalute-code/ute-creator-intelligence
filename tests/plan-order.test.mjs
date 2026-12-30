import test from 'node:test';
import assert from 'node:assert/strict';
import { byPlan, collapse, placeInDay, formatFor } from '../js/core/plan-order.js';
import { store } from '../js/core/store.js';

const R = (id, d, o = {}) => ({ id, title: id, account_id: 'ig', planned_date: d, planned_time: null, ...o });
const apply = (all, ps) => all.map((r) => ({ ...r, ...(ps.find((p) => p.id === r.id) || {}) }));
const day = (all, d) => all.filter((r) => r.planned_date === d).sort(byPlan).map((r) => r.id).join('');

test('sin orden manual, lo guardado se sigue viendo por hora', () => {
  const xs = [R('a', '2027-01-05'), R('b', '2027-01-05', { planned_time: '18:00' }), R('c', '2027-01-05', { planned_time: '09:00' })];
  assert.equal(day(xs, '2027-01-05'), 'cba');
});
test('arrastrar a otro día y ponerla encima de otra', () => {
  const all = [R('a', '2027-01-05'), R('b', '2027-01-06'), R('c', '2027-01-06')];
  const ps = placeInDay(all, all.filter((r) => r.planned_date === '2027-01-06'), 'a', '2027-01-06', 'c');
  assert.equal(day(apply(all, ps), '2027-01-06'), 'bac');
  assert.ok(ps.every((p) => Object.keys(p).every((k) => ['id', 'planned_date', 'sort_order'].includes(k))));
  assert.equal(ps.filter((p) => p.planned_date).length, 1);
});
test('reordenar en el mismo día no cambia fechas; soltar en su sitio no cambia nada', () => {
  const all = [R('a', '2027-01-05', { sort_order: 1 }), R('b', '2027-01-05', { sort_order: 2 })];
  const ps = placeInDay(all, all, 'b', '2027-01-05', 'a');
  assert.equal(day(apply(all, ps), '2027-01-05'), 'ba'); assert.ok(ps.every((p) => !p.planned_date));
  assert.deepEqual(placeInDay(all, all, 'b', '2027-01-05', null), []);
});
test('una pieza multicuenta se ve una vez y se mueve en todas sus cuentas, aunque el filtro muestre una', () => {
  const all = [R('a', '2027-01-05', { multi_id: 'm' }), R('b', '2027-01-05', { multi_id: 'm', account_id: 'tt' }), R('c', '2027-01-07')];
  assert.equal(collapse(all).length, 2);
  const out = apply(all, placeInDay(all, [all[2]], 'a', '2027-01-07', 'c'));
  assert.equal(out.filter((r) => r.planned_date === '2027-01-07').length, 3); assert.equal(day(out, '2027-01-07'), 'abc');
});
test('formato equivalente por red', () => {
  assert.equal(formatFor('tiktok', 'reel'), 'tiktok'); assert.equal(formatFor('instagram', 'tiktok'), 'reel'); assert.equal(formatFor('facebook', 'carrusel'), 'carrusel');
});

const setup = (kind, cols, rows = []) => {
  const sent = [];
  const chk = (o) => { const bad = Object.keys(o).find((k) => ['sort_order', 'multi_id'].includes(k) && !cols.includes(k)); if (bad) { const e = new Error(`Could not find the '${bad}' column of 'content_plan'`); throw e; } sent.push(o); };
  store._missing = new Set(); store.adapter = { kind, save: async () => {}, update: async (_c, _id, p) => chk(p) };
  store.supabase = { from: () => ({ insert: (o) => { const r = { data: { id: 1 }, error: null }; if ('title' in o) try { chk(o); } catch (e) { r.error = e; } return Object.assign(Promise.resolve(r), { select: () => ({ single: async () => r }) }); }, delete: () => ({ eq: async () => ({}) }) }) };
  store.state.accounts = [{ id: 'ig', platform: 'instagram', handle: 'ig' }, { id: 'fb', platform: 'facebook', handle: 'fb' }, { id: 'tt', platform: 'tiktok', handle: 'tt' }];
  store.state.content_plan = rows; store.state.plan_events = []; return sent;
};
test('multicuenta: crear, editar en todas y quitar una cuenta', async () => {
  setup('local', []);
  const base = { title: 'X', account_id: 'ig', platform: 'instagram', format: 'reel', planned_date: '2027-01-05' };
  const { id, failed } = await store.savePlanMulti(base, ['fb', 'tt']);
  assert.equal(failed.length, 0); assert.deepEqual(store.state.content_plan.map((r) => r.format), ['reel', 'reel', 'tiktok']);
  assert.equal(new Set(store.state.content_plan.map((r) => r.id)).size, 3);
  await store.savePlanMulti({ ...base, id, title: 'Y' }, ['tt']);
  assert.deepEqual(store.state.content_plan.map((r) => [r.account_id, r.title]), [['ig', 'Y'], ['tt', 'Y']]);
  await store.savePlanMulti({ ...base, id, title: 'Y' }, []);
  assert.equal(store.state.content_plan.length, 1); assert.equal(store.state.content_plan[0].multi_id, null);
});
test('base sin las columnas nuevas: se puede mover de día y no se duplican réplicas', async () => {
  const sent = setup('supabase', [], [R('a', '2027-01-05')]);
  await store.movePlans([{ id: 'a', planned_date: '2027-01-06', sort_order: 1 }]);
  assert.equal(store.state.content_plan[0].planned_date, '2027-01-06'); assert.ok(sent.every((p) => !('sort_order' in p)));
  await assert.rejects(store.savePlanMulti({ title: 'X', account_id: 'ig', planned_date: '2027-01-05' }, ['fb']), /multicuenta/);
  assert.equal(store.state.content_plan.length, 1);
});
test('mover: la pantalla cambia antes de guardar y, si falla, solo esa pieza vuelve a su lugar', async () => {
  setup('supabase', ['sort_order', 'multi_id'], [{ ...R('a', '2027-01-05'), title: 'A', copy: 'texto', sort_order: null, multi_id: null }, { ...R('b', '2027-01-06'), sort_order: null, multi_id: null }]);
  const real = store.adapter.update; store.adapter.update = async (t, id, p) => { if (id === 'a') throw new Error('sin conexión'); return real?.(t, id, p); };
  const w = store.movePlans([{ id: 'a', planned_date: '2027-01-06', sort_order: 1 }, { id: 'b', sort_order: 2 }]);
  assert.equal(store.state.content_plan[0].planned_date, '2027-01-06');
  await assert.rejects(w, /sin conexión/);
  const [a, b] = store.state.content_plan; assert.deepEqual([a.planned_date, a.sort_order, a.title, a.copy, b.sort_order], ['2027-01-05', null, 'A', 'texto', 2]);
});
