import test from 'node:test';
import assert from 'node:assert/strict';
import * as Q from '../js/core/query.js';
import { resolvePeriod, previousPeriod } from '../js/core/metrics.js';
import { enrichPosts } from '../js/core/analytics.js';

const st = { units: [{ id: 'u', name: 'Oficial', type: 'institucional' }], creators: [],
  accounts: [{ id: 'ig', platform: 'instagram', handle: 'ute', unit_id: 'u', owner_type: 'institucional' }, { id: 'fb', platform: 'facebook', handle: 'UTE', unit_id: 'u', owner_type: 'institucional' }, { id: 'tt', platform: 'tiktok', handle: 'ute', unit_id: 'u', owner_type: 'institucional' }],
  posts: [['1', 'ig', '2026-12-01'], ['2', 'ig', '2026-12-20'], ['3', 'fb', '2026-12-05'], ['4', 'ig', '2026-11-30']].map(([id, account_id, published_at]) => ({ id, account_id, published_at, platform: account_id === 'fb' ? 'facebook' : 'instagram', format: 'reel', title: id })),
  post_metrics: [['1', 100, 5], ['2', 300, 0], ['3', 200, null], ['4', 900, 9]].map(([post_id, reach, saves]) => ({ post_id, reach, saves, likes: 10, comments: 0, shares: 0, captured_at: '2026-12-28' })),
  account_snapshots: [{ account_id: 'ig', date: '2026-12-10', gained: 7, lost: 2 }, { account_id: 'ig', date: '2026-12-28', followers: 500, gained: 1, lost: 0 }] };
const en = enrichPosts(st);

test('mes concreto: completo si ya cerró, hasta el último dato si está en curso; el anterior usa los mismos días', () => {
  assert.deepEqual([resolvePeriod('mes:2026-11', '2026-12-28').from, resolvePeriod('mes:2026-11', '2026-12-28').to], ['2026-11-01', '2026-11-30']);
  const p = resolvePeriod('mes:2026-12', '2026-12-28'); assert.equal(p.to, '2026-12-28');
  assert.deepEqual([previousPeriod(p).from, previousPeriod(p).to], ['2026-11-01', '2026-11-28']);
  assert.equal(resolvePeriod('mes:2026-01', '2026-12-28').to, '2026-01-31');
  assert.equal(resolvePeriod('mes:2028-02', '2028-03-01').to, '2028-02-29');
});

test('acumulado por alcance: solo el mes y las cuentas pedidas', () => {
  const P = Q.monthPeriod('2026-12', '2026-12-28'); const accs = Q.accountsWithData(st);
  assert.deepEqual(accs.map((a) => a.id), ['ig', 'fb']);
  const s = (k) => Q.summarize(st, en, Q.scopeAccounts(accs, k), P);
  assert.deepEqual([s('all').n, s('all').reach], [3, 600]);
  assert.deepEqual([s('a:ig').n, s('a:ig').reach], [2, 400]);
  assert.equal(s('p:facebook').reach, 200); assert.equal(s('u:u').reach, 600);
  assert.equal(s('p:facebook').saves, null); // sin dato no es cero
  assert.deepEqual([s('a:ig').fol.net, s('a:ig').fol.since, s('a:ig').fol.end], [6, '2026-12-10', 500]);
  assert.equal(s('a:fb').fol.net, null);
});

test('ranking: sin dato va al final, el cero cuenta', () => {
  const P = Q.monthPeriod('2026-12', '2026-12-28'); const xs = Q.summarize(st, en, st.accounts, P).posts;
  assert.deepEqual(Q.rankPosts(xs, 'reach').map((x) => x.id), ['2', '3', '1']);
  assert.deepEqual(Q.rankPosts(xs, 'saves').map((x) => x.id), ['1', '2', '3']);
  assert.deepEqual(Q.rankAccounts(st, en, st.accounts, P, 'reach').map((r) => [r.a.id, r.v]), [['ig', 400], ['fb', 200]]);
  assert.equal(Q.rankAccounts(st, en, st.accounts, P, 'saves')[1].v, null);
});

test('meses con publicaciones, del más reciente al más antiguo', () => {
  assert.deepEqual([...Q.monthCounts(en)], [['2026-12', 3], ['2026-11', 1]]);
});
