import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { enemyIntel } = require('../upstreams/arknights-live/scripts/enemy-intel.cjs');
const engine = (extra = {}) => ({
  current: { gameVersion: 'V3_1_1', modeId: 'mode_multi_abyss', round: 13, players: [], ...extra },
  currentEnemyEffects: [{ id: 'aceffect_enemy_47', count: 1 }],
});

test('enemy attributes use observed effects, future scaling and no-attack metadata', async () => {
  const e = engine();
  const now = await enemyIntel(e, 'enemy_1005_yokai_2', 13);
  const future = await enemyIntel(e, 'enemy_1005_yokai_2', 14);
  assert.equal(now.source, 'live');
  assert.equal(future.source, 'estimate');
  assert.equal(now.defense, 50);
  assert.equal(now.resistance, 0);
  assert.equal(now.interval, 86 / 30);
  assert.equal(now.tilesPerSecond, now.speed * 0.5);
  const frost = await enemyIntel(e, 'enemy_1042_frostd', 13);
  assert.equal(frost.interval, null);
  assert.match(frost.mechanics.join(' '), /攻击速度/);
  assert.equal(await enemyIntel(e, 'constructor', 13), null);
  assert.equal(await enemyIntel(engine({gameVersion:'unknown'}), 'enemy_1005_yokai_2', 13), null);
});

test('boss profiles distinguish shared HP and hidden-core mechanics', async () => {
  const leader = { id:'boss_16', enemyId:'enemy_9037_aceel_2', hidden:true };
  const e = engine({ round:15, plannedBosses:{hidden:leader} });
  const estimated = await enemyIntel(e, leader.enemyId, 15);
  assert.equal(estimated.hpKind, 'estimatedPool');
  assert.match(estimated.mechanics.join(' '), /未被阻挡时获得特殊护盾/);
  assert.match(estimated.mechanics.join(' '), /雷暴/);
  e.current.boss = { ...leader, round:15, maxHp:32000000 };
  const captured = await enemyIntel(e, leader.enemyId, 15);
  assert.equal(captured.hp, 32000000);
  assert.equal(captured.hpKind, 'pool');
  const regular = await enemyIntel(engine({round:14,plannedBosses:{normal:{id:'boss_1',enemyId:'enemy_9013_acstmk',hidden:false}}}), 'enemy_9013_acstmk', 14);
  assert.doesNotMatch(regular.mechanics.join(' '), /旧日的剑与锤/);
});

test('hit-count enemies and shield variants describe their actual mechanics', async () => {
  const e=engine();
  const hits=await enemyIntel(e,'enemy_1204_msfhu',13);
  assert.equal(hits.hpKind,'hits');
  assert.ok(hits.mechanics.some(s=>s.includes('需要'+hits.hp+'次法术或真实伤害')));
  for (const [id, shield] of [['enemy_9019_actrpb','元素护盾'], ['enemy_9020_actrpc','频次护盾']]) {
    const info=await enemyIntel(e,id,13);
    assert.match(info.mechanics.join(' '), /无法被阻挡/);
    assert.ok(info.mechanics.some(s=>s.startsWith(shield)));
    assert.ok(!info.mechanics.some(s=>s.startsWith('法术护盾')));
  }
});

test('both supported versions provide finite attributes and mechanics for their entire enemy catalog', async () => {
  for (const version of ['V3_1','V3_1_1']) {
    const records=require('../upstreams/arknights-live/vendor/stronghold-sim/data/versions/act3autochess-'+version.toLowerCase()+'/enemies.json');
    for (const id of Object.keys(records)) {
      const info=await enemyIntel(engine({gameVersion:version}),id,13);
      assert.ok(info, id);
      assert.ok([info.hp,info.attack,info.defense,info.resistance,info.speed,info.interval??0].every(Number.isFinite), id);
      assert.ok(info.mechanics.length, id);
    }
  }
});
