// Replay the simulator's own match-level (non-battle) layer hooks for one round.
// The battle simulator reports only its IN_BATTLE layer gains.  Placement also changes
// <休整期结束时>, <战斗结束时>, <进入休整期时> and <回合开始时> layer gains, so a
// battle-only sum under-rates those layouts.  We rebuild the small part of PlayerState
// that those hooks read from the prep snapshot and run the real content handlers.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function importSim(paths, rel) {
  return import(pathToFileURL(join(paths.sim, ...rel.split('/'))).href);
}

export async function loadRoundLayerSupport(paths) {
  const [meta, builtin, player, common, bonds, rng] = await Promise.all([
    importSim(paths, 'server/match/effectsMeta.js'),
    importSim(paths, 'server/match/builtinMeta.js'),
    importSim(paths, 'server/match/PlayerState.js'),
    importSim(paths, 'server/match/match/common.js'),
    importSim(paths, 'server/match/bondsMeta.js'),
    importSim(paths, 'server/sim/rng.js'),
  ]);
  return {
    PlayerState: player.PlayerState,
    // Match.js gives prep and settlement effects their own stream. Recreate
    // it for each sample, including tied most-member bonds (机械师).
    metaRng: seed => rng.createRng(rng.deriveSeed(seed, 'meta')),
    computeBonds: bonds.computeBonds, pieceBonds: bonds.pieceBonds,
    EffectDispatcher: meta.EffectDispatcher,
    // Version-specific item buffs (e.g. 卫戍推荐信 -> prep_end_act_bond) are registered from
    // the loaded data, not from the simulator's default/fallback data set.
    makeRegistry(raw) {
      const registry=meta.createRegistry({builtins:false,content:true,log:{info(){},warn(){},error(){}}});
      builtin.registerBuiltins(registry,raw);
      return registry;
    },
    commitBattleLayerGains: common.commitBattleLayerGains,
    applyTempLayers: common.applyTempLayers,
  };
}

const DIR_NAMES = ['UP', 'RIGHT', 'DOWN', 'LEFT'];

function makeFakeMatch(gd, snapshot, seed, rngMeta) {
  let uid = 900000;
  const m = {
    gd, modeId: snapshot.modeId, difficulty: 'normal', isSolo: true,
    round: snapshot.round, phase: 'PREP', seed, roomCode: 'wsxy-layers',
    log: { info() {}, warn() {}, error() {} }, rngMeta,
    players: new Map(), nextUid: () => ++uid,
    teamMedicGranted: () => false,
    alivePlayers() { return [...this.players.values()].filter(p => p.alive); },
    toast() {}, tickerText() {}, tickerFor() {}, sendTo() {},
    chessExcluded: () => false, markPrivate() {},
    deployMapFor: () => ({}), deployFieldOf: () => 'normal',
    // Shared stock and future draws are not available in a prep snapshot.
    // Let the real handler see no draw and report the unmodelled follow-up.
    pool: {
      has: () => false, cap: () => 0, left: () => 0,
      // Shared stock is unknown in a prep snapshot. Report "not in the shared pool"
      // consistently with has()/left(): no copies are consumed or returned here, while
      // deterministic content such as 博士投影's promotion may still finish its hooks.
      take: () => 0, give: () => 0,
      roll() { m.skippedChessRoll = true; return null; },
    },
    // Band/operator grants (e.g. band_jesica giving 寻呼模块 at round 4) call the
    // ordinary acquireItem path. It reads the real item pool API even when the
    // grant passes requirePool:false. Layer replay is not a shop simulation:
    // allow the granted item into the shadow hand so its onGain hooks can run.
    itemPool: {
      cap: () => null, need: () => 1, held: () => 0, rawLeft: () => Infinity,
      left: () => Infinity, canGain: () => true, owe: () => 0, repay: () => 0, pick: () => null,
    },
    // Random choice pools are unknown without the live shared stock. Match the
    // existing pool.roll fallback: return no item and let the caller report an
    // unmodelled random follow-up instead of throwing from an incomplete match.
    rollPool(poolId) {
      const pool = gd.raw?.choices?.pools?.[poolId] || gd.choices?.pools?.[poolId];
      if (pool?.kind === 'chess') m.skippedChessRoll = true;
      else if (pool?.kind === 'equip') m.skippedEquipRoll = true;
      return null;
    },
    rollItemId() { m.skippedEquipRoll = true; return null; },
    rules: undefined,
    dispatcher: { dispatch() {} },
  };
  m.dispatch = (ps, hook, ev = {}, opts) => m.dispatcher.dispatch(ps, hook, ev, opts);
  m.dispatchItem = (ps, item, holder, hook, ev = {}) => m.dispatcher.dispatch(ps, hook, { ...ev, item, holder });
  return m;
}

function pieceFromSnapshot(u, nextItemUid) {
  const items = (u.items || []).map(id => ({ uid: nextItemUid(), kind: 'item', id, meta: {} }));
  return {
    uid: u.uid, kind: 'chess', id: u.chessId, items, meta: {},
    dir: DIR_NAMES[u.dir] || 'RIGHT', boughtRound: 0,
  };
}

// PlayerState.computeBonds reads gd.chess(piece.id).  A snapshot's DIY operator and a
// recruited/transfer-bond operator therefore need a per-snapshot GameData view: the
// slot/chess record alone does not know the chosen operator or bondList.
export function gameDataWithSnapshotBonds(ds, gd, snapshot) {
  const overrides = new Map();
  for (const u of [...(snapshot.board || []), ...(snapshot.bench || [])]) {
    const base = gd.chess(u.chessId);
    if (!base) continue;
    const ld = u.loadout || {};
    let rec = base;
    if (base.isDiy || ld.charType === 3) {
      const charId = ld.charId || u.charId;
      if (charId) {
        const diy = { charId, skillIndex: Number.isInteger(ld.skillIndex) ? ld.skillIndex : 2 };
        if (ld.currentEquip) diy.uniEquipId = ld.currentEquip;
        const def = ds.getChess(u.chessId, { diy });
        if (def) rec = { ...base, name: def.name || base.name, charId: def.charId || base.charId, bonds: [...(def.bonds || [])] };
      }
    } else if (Array.isArray(ld.bondList) && ld.bondList.length) {
      rec = { ...base, bonds: [...new Set(ld.bondList.filter(id => gd.bond(id)))] };
    }
    overrides.set(u.chessId, rec);
  }
  if (!overrides.size) return gd;
  const view = Object.create(gd);
  view.raw = { ...gd.raw, chess: { ...(gd.raw?.chess || {}), ...Object.fromEntries(overrides) } };
  view._chess = { ...(gd._chess || {}), ...Object.fromEntries(overrides) };
  view.chess = id => overrides.get(id) || gd.chess(id);
  return view;
}

/**
 * Build a per-run evaluator for one candidate layout.
 * `battleResult` is the browser's normal-round per-player result (it supplies the
 * surviving-unit list for <战斗结束时> handlers and any tempLayerGains).
 * Returns { gains, byUnit, byStage } for the whole round. `gains` is the canonical total;
 * byUnit/byStage explain predicted contributions (battle unit attribution comes from
 * unitLayerGains, boundary attribution from the real meta handler source piece).
 */
export function createRoundLayerEvaluator(support, gd, snapshot, ds) {
  if (!ds) throw Error('回合叠层推演缺少数据源');
  const metaGd = gameDataWithSnapshotBonds(ds, gd, snapshot);
  return function evaluateRoundLayers(battleResult, seed = 1) {
    const m = makeFakeMatch(metaGd, snapshot, seed, support.metaRng(seed));
    const dispatcher = new support.EffectDispatcher(m, support.registry);
    m.dispatcher = dispatcher;
    const ps = new support.PlayerState(m, {
      seat: snapshot.seat, playerId: `seat-${snapshot.seat}`, name: '本席', isBot: true, connected: true,
    });
    m.players.set(ps.playerId, ps);
    for (const b of snapshot.bonds || []) ps.layers[b.id] = Number.isFinite(b.layers) ? b.layers : 0;
    ps.bandId = snapshot.bandId || null;
    ps.command = snapshot.commandEffectId
      ? { bandId: snapshot.bandId, currentEffectId: snapshot.commandEffectId, records: {} }
      : null;
    ps.shop.level = snapshot.shopLevel || 1;
    ps.funds = snapshot.funds || 0;
    ps.looseItems = snapshot.looseItems || 0;
    const stats = snapshot.roundStats || {};
    ps.round = {
      refreshes: stats.refreshes || 0, buys: stats.buys || 0, sells: stats.sells || 0,
      spent: stats.spent || 0, gainedChess: stats.gainedChess || 0, arts: stats.arts || 0,
    };
    ps._deployMap = {};
    let itemUid = 5000000;
    const nextItemUid = () => ++itemUid;
    for (const u of snapshot.board || []) ps.board.set(`${u.x + 7},${u.y}`, pieceFromSnapshot(u, nextItemUid));
    let freeHand = 0;
    for (const u of snapshot.bench || []) {
      const piece = pieceFromSnapshot(u, nextItemUid);
      const idx = Number.isInteger(u.slot) && u.slot >= 0 && u.slot < ps.hand.length ? u.slot : ps.hand.indexOf(null, freeHand);
      const at = idx >= 0 ? idx : freeHand;
      ps.hand[at] = piece;
      freeHand = at + 1;
    }
    let choiceIdx = 0;
    for (const picked of snapshot.pickedBuffChoices || []) {
      const id = picked?.id;
      if (!id) continue;
      const card = gd.raw?.choices?.cards?.tactic?.find?.(c => c.effectId === id);
      if (card && !card.team && picked.seat !== snapshot.seat) continue;
      ps.effects.push({ id: `choice:${id}#${choiceIdx++}`, key: `choice:${id}`, data: { effectId: id }, params: { prepOk: true }, battle: true });
    }
    ps.recompute();
    const initial = { ...ps.layers };
    const byUnit = {}, byStage = {};
    const add = (table, key, bond, amount) => {
      if (!(amount > 0)) return;
      const row = table[key] || (table[key] = {});
      row[bond] = (row[bond] || 0) + amount;
    };
    let stage = 'prepEnd';
    // Keep deterministic receipts separate from layer gains so callers can
    // verify exactly what a boundary handler granted and at which stage.
    const grantedItems = [], grantedChess = [];
    const acquireItem = ps.acquireItem.bind(ps);
    ps.acquireItem = function (itemId, opts = {}) {
      const result = acquireItem(itemId, opts);
      if (result) grantedItems.push({id:itemId,name:gd.item(itemId)?.name||itemId,stage});
      return result;
    };
    const acquireChess = ps.acquireChess.bind(ps);
    ps.acquireChess = function (chessId, opts = {}) {
      const result = acquireChess(chessId, opts);
      if (result) grantedChess.push({id:chessId,name:gd.chess(chessId)?.name||chessId,stage,source:opts?.source||null});
      return result;
    };
    for (const [uid, bonds] of Object.entries(battleResult?.unitLayerGains || {})) {
      for (const [bond, amount] of Object.entries(bonds || {})) add(byUnit, String(uid), bond, amount);
    }
    for (const [bond, amount] of Object.entries(battleResult?.layerGains || {})) add(byStage, 'battle', bond, amount);
    // Attribute every meta-handler addLayers() to its real source (garrison piece, item holder,
    // or the stage when no operator is responsible). This is display attribution only.
    const sourceStack = [];
    const originalCall = dispatcher._call.bind(dispatcher);
    dispatcher._call = function (callPs, key, handler, hook, source, ev, repeat = 1) {
      sourceStack.push({ source, stage });
      try { return originalCall(callPs, key, handler, hook, source, ev, repeat); }
      finally { sourceStack.pop(); }
    };
    const originalAdd = ps.addLayers.bind(ps);
    ps.addLayers = function (bond, n, opts = {}) {
      const added = originalAdd(bond, n, opts);
      if (added > 0) {
        const frame = sourceStack[sourceStack.length - 1];
        const source = frame?.source;
        const uid = source?.kind === 'item'
          ? (source.holder?.uid ?? source.piece?.uid)
          : source?.piece?.uid;
        if (Number.isInteger(uid)) add(byUnit, String(uid), bond, added);
        add(byStage, frame?.stage || stage, bond, added);
      }
      return added;
    };
    dispatcher.dispatch(ps, 'onPrepEnd', { round: snapshot.round });
    stage = 'battle';
    support.commitBattleLayerGains(metaGd, ps, battleResult?.layerGains || {}, (p, hook, ev) => dispatcher.dispatch(p, hook, ev));
    support.applyTempLayers(metaGd, ps, battleResult);
    stage = 'battleEnd';
    dispatcher.dispatch(ps, 'onBattleResult', {
      result: battleResult, lpLoss: 0, perfect: battleResult?.perfect !== false, unite: null,
    });
    ps.recompute();
    m.round = snapshot.round + 1;
    m.phase = 'ROUND_START';
    stage = 'roundStart';
    ps.round = { refreshes: 0, buys: 0, sells: 0, spent: 0, gainedChess: 0, arts: 0 };
    ps.pendingLayerGains = null;
    ps.ready = false;
    dispatcher.dispatch(ps, 'onRoundStart', { round: m.round });
    ps.recompute();
    m.phase = 'PREP';
    stage = 'nextPrep';
    dispatcher.dispatch(ps, 'onPrepStart', { round: m.round });
    ps.recompute();
    if (dispatcher.errors > 0) {
      const first = dispatchErrInfo(dispatcher);
      throw Error(`回合开始/结束叠层推演失败：${first}`);
    }
    const gains = {};
    for (const id of Object.keys(ps.layers)) {
      const d = (ps.layers[id] || 0) - (initial[id] || 0);
      if (d > 0) gains[id] = d;
    }
    // Reconcile direct layer writes / caps that have no addLayers() call.
    for (const [bond, amount] of Object.entries(gains)) {
      const accounted = Object.values(byStage).reduce((n, row) => n + (row[bond] || 0), 0);
      if (amount > accounted) add(byStage, 'other', bond, amount - accounted);
    }
    return { gains, byUnit, byStage, grantedItems, grantedChess,
      ...(m.skippedChessRoll ? {skippedChessRoll:true} : {}),
      ...(m.skippedEquipRoll ? {skippedEquipRoll:true} : {}) };
  };
}

function dispatchErrInfo(dispatcher) {
  const [key, rec] = dispatcher.errorsByKey.entries().next().value || ['unknown', { count: dispatcher.errors }];
  return `${key}${rec?.count > 1 ? ` ×${rec.count}` : ''}`;
}
