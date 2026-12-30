import test from 'node:test';
import assert from 'node:assert/strict';
import { blocked, defaultGroup, groupAccounts, mainOf, pickNets } from '../js/core/account-groups.js';

const units = [{ id: 'f', name: 'Facultad FDCAS', type: 'facultad' }, { id: 'c', name: 'Sede Cuenca', type: 'otra' }, { id: 'u', name: 'Universidad UTE (institucional)', type: 'institucional' }, { id: 'a', name: 'Facultad de Arquitectura y Urbanismo', type: 'facultad' }];
const acc = (id, unit_id, platform) => ({ id, unit_id, platform, handle: id });
const accs = [acc('ffb', 'f', 'facebook'), acc('fig', 'f', 'instagram'), acc('ftt', 'f', 'tiktok'), acc('cig', 'c', 'instagram'), acc('cfb', 'c', 'facebook'), acc('uig', 'u', 'instagram'), acc('att', 'a', 'tiktok'), acc('x', null, 'facebook')];
const groups = groupAccounts(accs, units); const g = (id) => groups.find((x) => x.id === id);

test('una entrada por facultad, con nombre corto y sus redes en orden', () => {
  assert.deepEqual(groups.map((x) => x.name), ['UTE oficial', 'Arquitectura y Urbanismo', 'FDCAS', 'Sede Cuenca', 'Sin facultad']);
  assert.deepEqual(g('f').accs.map((a) => a.platform), ['instagram', 'tiktok', 'facebook']);
});
test('por defecto Instagram y TikTok, nunca Facebook si hay otra', () => {
  assert.deepEqual(pickNets(g('f')), ['fig', 'ftt']); assert.deepEqual(pickNets(g('c')), ['cig']); assert.deepEqual(pickNets(g('a')), ['att']); assert.deepEqual(pickNets(g('-')), ['x']);
  assert.deepEqual(pickNets(g('c'), ['facebook']), ['cfb']);
});
test('facultad inicial: filtro, única, última usada o la más planificada; si no, se elige', () => {
  const plan = [{ creator_id: 'd', account_id: 'fig' }, { creator_id: 'd', account_id: 'ffb' }, { creator_id: 'd', account_id: 'cig' }];
  assert.equal(defaultGroup(groups, { accountId: 'cfb', unitId: 'f' }), 'c'); assert.equal(defaultGroup(groups, { unitId: 'f', lastId: 'c' }), 'f');
  assert.equal(defaultGroup(groups, { creatorId: 'd', plan }), 'f'); assert.equal(defaultGroup(groups, { creatorId: 'd', plan, lastId: 'c' }), 'c');
  assert.equal(defaultGroup([g('a')]), 'a'); assert.equal(defaultGroup(groups), '');
});
test('la principal se conserva y, si se quita, pasa a una red que sale sola', () => {
  assert.equal(mainOf(accs, ['fig', 'ffb'], 'ffb'), 'ffb'); assert.equal(mainOf(accs, ['ftt', 'ffb'], 'fig', g('f').accs), 'ffb');
  assert.equal(mainOf(accs, ['cig', 'ftt'], '', g('f').accs), 'ftt'); assert.equal(mainOf(accs, [], 'fig'), '');
});
test('historias fuera de TikTok, salvo una pieza que ya estaba ahí', () => {
  assert.equal(blocked(accs[2], 'historia'), true); assert.equal(blocked(accs[2], 'historia', ['ftt']), false); assert.equal(blocked(accs[1], 'historia'), false);
});
