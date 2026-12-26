// The overlay requests one profile at a time. Keep version tables and simulation code
// out of the renderer and the high-frequency frame channel.
const modes = new Map();
let modules;
function loadModules() {
  return modules ??= Promise.all([
    import('./sim-spec-builder.mjs'),
    import('../vendor/stronghold-sim/server/data.js'),
    import('../vendor/stronghold-sim/server/match/gamedata.js'),
    import('../vendor/stronghold-sim/server/match/waves.js'),
    import('../vendor/stronghold-sim/server/sim/units.js'),
    import('../vendor/stronghold-sim/server/sim/constants.js'),
  ]);
}

function waveOverrides(gd, round, bossId) {
  const cfg = gd.roundCfg(round);
  let id = bossId ? cfg?.bossTemplates?.[bossId] : cfg?.template;
  if (!id) return {};
  if (bossId) {
    const base = id.replace(/_s$/, '');
    const variant = gd.isSolo ? base + '_s' : base;
    if (gd.wave(variant)) id = variant;
  }
  return gd.wave(id)?.overrides ?? {};
}

// The three 碎铳之簧 share a handbook page but spawn with different shields (kitSpring).
const springs = {
  enemy_9018_actrpa: '法术护盾',
  enemy_9019_actrpb: '元素护盾',
  enemy_9020_actrpc: '频次护盾',
};

function mechanics(enemy, hidden, enemies, hits) {
  const shield = springs[enemy.key];
  if (shield) {
    return enemies.enemy_9018_actrpa.abilities.map(a => a.text)
      .filter(text => text.startsWith('【') || text.startsWith(shield));
  }
  const lines = [];
  for (const ability of enemy.abilities ?? []) {
    const text = ability.text?.trim();
    if (!text || text === '飞行单位') continue;
    if (text === '隐秘核心' && !hidden) break;
    lines.push(hits ? text.replace(/需要\d+次/, '需要' + hits + '次') : text);
  }
  if (!lines.length && enemy.desc) lines.push(enemy.desc.trim());
  return lines;
}

const immunities = {
  stun: '眩晕', silence: '沉默', sleep: '沉睡', frozen: '冻结', levitate: '浮空',
  feared: '恐惧', attract: '引诱', palsy: '麻痹', disarmedCombat: '缴械',
  groundBound: '束缚', teleport: '传送',
};

async function enemyIntel(engine, id, round) {
  if (typeof id !== 'string' || !Number.isInteger(round) || round < 1 || round > 15) return null;
  const { gameVersion, modeId, round: currentRound, plannedBosses, boss, players } = engine.current;
  if (!['V3_1', 'V3_1_1'].includes(gameVersion)) return null;
  const effects = engine.currentEnemyEffects;
  const [builder, data, { GameData }, { roundMods }, { frameInterval }, { ASPD_MIN, ASPD_MAX, MOVE_SCALE }] = await loadModules();
  const version = builder.versionToSpId(gameVersion);
  const raw = data.getVersionData(version);
  const enemy = builder.own(raw.enemies, id);
  if (!enemy?.stats) return null;

  const leader = boss?.round === round ? boss : round === 14 ? plannedBosses?.normal : round === 15 ? plannedBosses?.hidden : null;
  const isBoss = leader?.enemyId === id;
  let stats = enemy.stats;
  let source = 'base';
  let mods = {};
  let pool = null;
  let partial = false;
  if (builder.own(raw.config?.modes, modeId)) {
    const key = version + '/' + modeId;
    if (!modes.has(key)) modes.set(key, new GameData(raw, modeId));
    const gd = modes.get(key);
    const overrides = waveOverrides(gd, round, leader?.id);
    const override = builder.own(overrides, id)?.stats;
    if (override) stats = { ...stats, ...override };
    const snapshot = round === currentRound
      ? { round, enemyEffects: effects }
      : { round, isFutureWave: true, currentRound, currentEnemyEffects: effects };
    const result = builder.resolveEnemyScaleForSnapshot(snapshot, gd, raw.effects, modeId, version);
    source = result.source === 'live-302' ? 'live' : 'estimate';
    partial = result.unknownIds.length > 0;
    const exclude = raw.effects[result.scale.roundEnemyExcludeEffect]?.buffs?.[0]?.bbStr?.enemy_exclude;
    if (!exclude?.split('|').includes(id)) mods = roundMods(result.scale, isBoss);
    if (isBoss && gd.boss(leader.id)) {
      const alive = players.filter(p => p.hp == null || p.hp > 0).length;
      pool = gd.bossPoolHp(leader.id, alive || undefined);
    }
  }
  // The shared boss pool replaces the handbook's single-body HP. A captured
  // bossBattleInfo takes priority over an estimate based on current survivors.
  const observed = isBoss && boss?.round === round && boss.maxHp > 0;
  if (observed) pool = boss.maxHp;
  const noAttack = enemy.applyWay === 'NONE';
  const aspd = Math.min(ASPD_MAX, Math.max(ASPD_MIN, stats.aspd + (mods.aspdAdd ?? 0)));
  const immune = [...Object.keys(stats.immunities ?? {}).filter(k => stats.immunities[k]), ...(stats.otherImmunities ?? [])];
  // TIMES is the wave family, including the parent. Only the spawned 器物 use hit points as hits.
  const hits = /^enemy_(1196|1198|1200|1202|1204|1208|1210)_msf/.test(id);
  const hp = Math.max(1, Math.round(stats.maxHp * (mods.hpMul ?? 1) / (hits ? mods.supplyHpMul ?? 1 : 1)));
  const speed = stats.moveSpeed * (mods.speedMul ?? 1);
  return {
    source, partial, hp: pool ?? hp,
    hpKind: pool != null ? (observed ? 'pool' : 'estimatedPool') : hits ? 'hits' : 'unit',
    attack: Math.round(stats.atk * (mods.atkMul ?? 1)), defense: stats.def, resistance: stats.res,
    speed, tilesPerSecond: speed * MOVE_SCALE,
    interval: noAttack ? null : frameInterval(stats.bat * 100 / aspd),
    flying: stats.motion === 'FLY', range: stats.rangeRadius, weight: stats.massLevel,
    attackType: noAttack ? '无普攻' : ({ MELEE: '近战', RANGED: '远程', ALL: '近远程' }[enemy.applyWay] ?? '') +
      stats.dmgTypes.map(k => ({ phys: '物理', arts: '法术' })[k]).filter(Boolean).join('/'),
    immune: immune.map(k => immunities[k]).filter(Boolean),
    mechanics: mechanics(enemy, isBoss && leader.hidden, raw.enemies, hits ? hp : null),
  };
}

module.exports = { enemyIntel };
