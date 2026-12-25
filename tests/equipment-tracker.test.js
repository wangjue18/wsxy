import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildEquipmentSources, trackedShopHits } from '../src/tactics/equipment-tracker.js';

function versionData(version) {
  const base = new URL(`../upstreams/arknights-live/vendor/stronghold-sim/data/versions/${version}/`, import.meta.url);
  const raw = {
    chess: JSON.parse(readFileSync(new URL('chess.json', base), 'utf8')),
    items: JSON.parse(readFileSync(new URL('items.json', base), 'utf8')),
    garrisons: JSON.parse(readFileSync(new URL('garrisons.json', base), 'utf8')),
  };
  const catalog = [...new Map(Object.values(raw.items).filter(x => !x.isGolden && x.isEquipmentLike !== false)
    .map(x => [x.name, { name:x.name, tier:x.tier }]))].map(([, x]) => x);
  return { raw, catalog };
}

test('equipment-granting operator traits are derived from version data, with version and level rules', () => {
  const { raw, catalog } = versionData('act3autochess-v3_1_1');
  const sources = buildEquipmentSources(raw, 6, catalog);
  const byOperator = Object.fromEntries(sources.map(x => [x.operator, x]));
  assert.deepEqual(byOperator['承曦格雷伊'].items, ['灵巧涡轮手套', '精准狙击镜', '随身身份牌'].sort());
  assert.ok(byOperator['凯瑟琳'].items.includes('维式重锤'));
  assert.ok(byOperator['凯瑟琳'].items.includes('坚固维式重锤'));
  for (const [operator, item] of [['卡涅利安', '迅捷作战粮'], ['奥尔佳', '乌萨斯呼吸器'], ['耶拉', '谢拉格不融冰'],
    ['诗怀雅', '盟约之币'], ['车尔尼', '莱塔尼亚小鼓'], ['缪尔赛思', '变形同构体'], ['异客', '拟态物质']]) {
    assert.ok(byOperator[operator]?.items.includes(item), `${operator} should grant ${item}`);
  }
  assert.match(byOperator['凯瑟琳'].reasons.join(' '), /获得一件维式重锤/);
  assert.equal(sources.some(x => x.operator === '承曦格雷伊' && x.items.includes('不退者之盾')), false);
  assert.equal(byOperator['酒神'].items.length, catalog.filter(x => x.tier <= 6).length);
  assert.equal(buildEquipmentSources(raw, 2, catalog).find(x => x.operator === '酒神').items
    .every(name => catalog.find(x => x.name === name).tier <= 2), true);
  assert.equal(raw.chess && sources.some(x => x.operator === 'chess_char_2_14_b'), false);
});

test('version-specific grants change with the data version', () => {
  const old = versionData('act3autochess-v3_1');
  const oldSources = buildEquipmentSources(old.raw, 5, old.catalog);
  const grey = oldSources.find(x => x.operator === '承曦格雷伊');
  assert.deepEqual(grey.items, ['精准狙击镜']);
  assert.ok(oldSources.some(x => x.operator === '乌有' && x.items.includes('盟约之币')));
});

test('tracker alerts only for unsold matching equipment or an operator that can provide it', () => {
  const { raw, catalog } = versionData('act3autochess-v3_1_1');
  const sources = buildEquipmentSources(raw, 6, catalog);
  const shop = [
    { i:0, kind:'char', n:'承曦格雷伊', p:3 },
    { i:1, kind:'item', n:'灵巧涡轮手套', p:2 },
    { i:2, kind:'item', n:'精准狙击镜', p:3, sold:true },
    { i:3, kind:'item', n:'不退者之盾', p:3 },
    { i:4, kind:'char', n:'酒神', p:6 },
  ];
  const wanted = ['灵巧涡轮手套', '精准狙击镜', '不退者之盾'];
  const hits = trackedShopHits(wanted, shop, sources);
  assert.equal(hits.length, 7);
  assert.deepEqual(hits.filter(x=>x.shopName==='承曦格雷伊').map(x => [x.slot, x.equipment, x.via]).sort(), [
    [1, '灵巧涡轮手套', 'operator'], [1, '精准狙击镜', 'operator'],
  ].sort());
  assert.deepEqual(hits.filter(x=>x.via==='shelf').map(x => [x.slot, x.shopName]), [[2, '灵巧涡轮手套'], [4, '不退者之盾']]);
  assert.equal(hits.filter(x=>x.shopName==='酒神').length, 3);
  assert.equal(trackedShopHits(wanted, [{ i:0, kind:'char', n:'承曦格雷伊', sold:true }], sources).length, 0);
  assert.equal(trackedShopHits(wanted, [{ i:2, kind:'item', n:'精准狙击镜', sold:true }], sources).length, 0);
  assert.equal(trackedShopHits(wanted, [{ i:3, kind:'item', n:'不退者之盾' }], sources).length, 1);
});
