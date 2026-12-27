// WSYX -> Arknights Live overlay hand-off.  Writes only the fields the overlay needs;
// the full search remains in the WSYX workbench.

export const OVERLAY_SCHEMA = 'wsyx.overlay-tactics/1';
export const OVERLAY_RUN_SCHEMA = 'wsyx.overlay-tactics-run/1';

export function boardSignature(board) {
  return (board || [])
    .map(u => [Number(u.uid ?? u.id), Number(u.x), Number(u.y), Number(u.dir ?? u.dn)].join(':'))
    .sort()
    .join('|');
}

function numberOr(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

function score(s, portraits = {}, targetBonds = []) {
  const effectiveLayers = targetBonds.length
    ? targetBonds.reduce((sum,id)=>sum+(Number.isFinite(s?.byBond?.[id]) ? s.byBond[id] : 0),0)
    : numberOr(s?.layers);
  const out = {
    leaks: numberOr(s?.leaks), worst: numberOr(s?.worst), clear: numberOr(s?.clear),
    layers: numberOr(s?.layers), effectiveLayers, changes: numberOr(s?.changes),
    byBond: Object.fromEntries(Object.entries(s?.byBond || {})
      .filter(([, n]) => Number.isFinite(n) && n > 0)),
    board: (s?.board || []).map(u => ({
      ...(Number.isInteger(u.fromSlot) ? {fromSlot:u.fromSlot} : {}),
      uid:u.uid, name:u.name || '', charId:u.charId || portraits[u.uid] || '', x:u.x, y:u.y, dir:u.dir,
    })),
  };
  if (Number.isFinite(s?.remaining)) out.remaining = s.remaining;
  if (s?.bondChanges?.length) out.bondChanges = s.bondChanges;
  if (s?.byUnit && Object.keys(s.byUnit).length) out.byUnit = s.byUnit;
  if (s?.byStage && Object.keys(s.byStage).length) out.byStage = s.byStage;
  if (s?.diagnosis && typeof s.diagnosis.summary === 'string') {
    out.diagnosis = {
      kind: String(s.diagnosis.kind || 'leak'), summary: s.diagnosis.summary,
      details: Array.isArray(s.diagnosis.details) ? s.diagnosis.details.map(String) : [],
      topLeaked: (Array.isArray(s.diagnosis.topLeaked) ? s.diagnosis.topLeaked : [])
        .filter(x => x && typeof x.name === 'string').map(x => ({
          id:String(x.id || ''), name:x.name, avgCount:numberOr(x.avgCount), flying:!!x.flying,
        })),
      timeoutRate: numberOr(s.diagnosis.timeoutRate),
    };
  }
  return out;
}

export function summarizePlacement(result, bondNames = {}, portraits = {}, summons = [], unitMeta = {}) {
  const targetBonds = [...new Set((Array.isArray(result.targetBonds) ? result.targetBonds : [])
    .filter(id => typeof id === 'string' && id))];
  const plans = [];
  const seen = new Set();
  const add = (key, label, value) => {
    if (!value || result.simulationOnly) return;
    const sig = boardSignature(value.board);
    if (seen.has(sig)) return;
    seen.add(sig);
    plans.push({ key, label, ...score(value, portraits, targetBonds) });
  };
  if (result.simulationOnly) {
    // Teammates receive a current-board simulation without placement proposals.
  } else if (result.same) {
    add('guard', '保血·叠层同解', result.guard);
    add('alternative', '备选', result.alternative);
  } else {
    add('guard', '保血', result.guard);
    add('stack', '叠层最高', result.stack);
  }
  // IPC JSON serialization loses object identity, so dedupe is always by board signature.
  add('balance', '平衡', result.balance);
  const knownUnits = { ...unitMeta };
  for (const u of result.baseline?.board || []) {
    knownUnits[u.uid] = { ...(knownUnits[u.uid] || {}), name: u.name || knownUnits[u.uid]?.name || `#${u.uid}`,
      charId: u.charId || knownUnits[u.uid]?.charId || portraits[u.uid] || '' };
  }
  const possibleBonds = new Set();
  for (const row of [result.baseline, ...(result.scores || [])]) {
    for (const [id,gain] of Object.entries(row?.byBond || {})) if (Number.isFinite(gain) && gain > 0) possibleBonds.add(id);
  }
  for (const id of targetBonds) possibleBonds.add(id);
  const names = Object.fromEntries(Object.entries(bondNames || {})
    .filter(([id, name]) => typeof id === 'string' && typeof name === 'string'));
  const bondChoices = [...possibleBonds].sort((a,b) =>
    numberOr(result.baseline?.byBond?.[b]) - numberOr(result.baseline?.byBond?.[a])
    || (names[a] || a).localeCompare(names[b] || b, 'zh-CN'));
  return {
    mapName: result.mapName || '', count: numberOr(result.count), evaluated: numberOr(result.evaluated),
    benchEvaluated: numberOr(result.benchEvaluated),
    seeds: numberOr(result.seeds), targetRound: Number.isInteger(result.targetRound) ? result.targetRound : null,
    ...(result.search?.submitted ? {search:{
      scored:numberOr(result.search.scored), submitted:numberOr(result.search.submitted)
    }} : {}),
    simulationOnly:!!result.simulationOnly,provisional:!!result.provisional,
    simulations:result.simulations,finalists:result.finalists,pilotSeeds:result.pilotSeeds,
    same: !!result.same,
    assumptions: Array.isArray(result.assumptions) ? result.assumptions.map(String) : [],
    targetBonds, bondChoices,
    tiles: (Array.isArray(result.tiles) ? result.tiles : [])
      .filter(t => Number.isInteger(t?.x) && Number.isInteger(t?.y) && typeof t?.type === 'string')
      .map(t => ({ x:t.x, y:t.y, type:t.type })),
    summons: (Array.isArray(summons) ? summons : [])
      .filter(s => Number.isFinite(s?.ownerUid) && Number.isInteger(s?.x) && Number.isInteger(s?.y))
      .map(s => ({ ownerUid:s.ownerUid, x:s.x, y:s.y })),
    original: score(result.baseline, portraits, targetBonds), plans,
    bondNames: names,
    unitMeta: knownUnits,
  };
}

function inactive(now) {
  return {
    schema: OVERLAY_SCHEMA, updatedAt: now, follow: false, status: 'inactive',
    message: '在 Live 开启监听后，内置战术服务会自动显示本席摆位建议。',
  };
}

function withRevision(revision) {
  return {
    schema: OVERLAY_SCHEMA, follow: true, revision,
    status: 'loading', message: '战术服务正在准备当前局面…',
  };
}

function strings(value) {
  return Array.isArray(value) ? value.filter(v => typeof v === 'string') : [];
}

function intelFromEvent(event) {
  if (!Array.isArray(event.waves)) return undefined;
  return {
    waves: event.waves.map(w => ({
      round: w.round, label: String(w.label || w.type || ''), boss: String(w.boss || ''),
      enemies: (Array.isArray(w.enemies) ? w.enemies : [])
        .filter(e => typeof e?.name === 'string' && Number.isFinite(e.count))
        .map(e => ({ name:e.name, count:e.count })),
    })),
    tips: (Array.isArray(event.tips) ? event.tips : []).map(t => ({
      reason: String(t.reason || ''), advice: String(t.advice || ''),
      rounds: (Array.isArray(t.rounds) ? t.rounds : []).filter(Number.isInteger),
      warnings: strings(t.warnings), choices: strings(t.choices),
      notes: (Array.isArray(t.notes) ? t.notes : []).map(n => ({
        text: String(n?.text || ''),
        rounds: (Array.isArray(n?.rounds) ? n.rounds : []).filter(Number.isInteger),
        choices: strings(n?.choices),
      })).filter(n => n.text),
    })).filter(t => t.reason || t.advice),
    shop: (!event.ctx?.offerOpen && Array.isArray(event.ctx?.shop) ? event.ctx.shop : [])
      .filter(s => Number.isFinite(s?.i) && typeof s.n === 'string' && s.n)
      .map(s => ({ i:s.i, n:s.n, kind:String(s.kind || ''), ...(Number.isFinite(s.p) ? { p:s.p } : {}),
        ...(s.sold === true ? { sold:true } : {}) })),
    equipmentCatalog: [...new Map((Array.isArray(event.ctx?.items) ? event.ctx.items : [])
      .filter(item => typeof item?.name === 'string' && item.name && Number.isFinite(item.tier))
      .map(item => [item.name, { name:item.name, tier:item.tier }]))].map(([, item]) => item)
      .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, 'zh-CN')),
    equipmentSources: (Array.isArray(event.equipmentSources) ? event.equipmentSources : [])
      .filter(x => typeof x?.operator === 'string' && Array.isArray(x.items))
      .map(x => ({ operator:x.operator, items:strings(x.items), reasons:strings(x.reasons) })),
    shopTargets: (Array.isArray(event.shopTargets) ? event.shopTargets : []).map(x => ({
      slot: x.slot, name: String(x.name || ''), round: x.round,
    })),
  };
}

/** Apply one worker/session event to the small overlay file state. */
export function nextOverlay(previous, event, now = Date.now()) {
  const type = event?.type;
  if (type === 'opening') {
    return event.follow
      ? { schema: OVERLAY_SCHEMA, updatedAt: now, follow: true, revision: null, status: 'waiting', message: '正在连接内置战术服务…' }
      : inactive(now);
  }
  if (type === 'waiting') {
    // During COMBAT the live exporter has no prep snapshot. Keep the last ready
    // forecast/intel for that same round; the renderer validates round + board
    // signature, and the next round's "view" or a manual stop replaces it.
    if (previous?.schema === OVERLAY_SCHEMA && previous.follow && previous.status === 'ready' && previous.result) {
      return { ...previous, updatedAt:now, message:event.message || previous.message || '' };
    }
    return {
      schema: OVERLAY_SCHEMA, updatedAt: now, follow: true,
      revision: Number.isInteger(event.revision) ? event.revision : null,
      status: 'waiting', message: event.message || '等待本席进入休整期',
    };
  }
  if (!previous || previous.schema !== OVERLAY_SCHEMA || !previous.follow) return null;
  if (Number.isInteger(event.revision) && Number.isInteger(previous.revision) && event.revision < previous.revision) return null;
  const revision = Number.isInteger(event.revision) ? event.revision : previous.revision;
  let next = revision === previous.revision ? { ...previous, updatedAt: now }
    : { ...withRevision(revision), updatedAt: now };
  switch (type) {
    case 'intel':
      return {...next,intel:intelFromEvent(event)??next.intel};
    case 'loading':
      return { ...next, status: 'loading', message: '战术服务已切换局面，正在准备推演…', progress: undefined, result: undefined };
    case 'view':
      {
        const units = Array.isArray(event.ctx?.units) ? event.ctx.units : event.board || [];
        const portraits = Object.fromEntries(units.filter(u => u?.charId).map(u => [u.uid, u.charId]));
        const unitMeta = Object.fromEntries(units.filter(u => u && Number.isInteger(u.uid)).map(u => [u.uid,
          { name: u.name || `#${u.uid}`, charId: u.charId || '' }]));
      return {
        ...next, status: 'loading', message: event.message || '战术服务正在推演当前摆位…',
        round: event.round, seat: event.seat, gameVersion: event.gameVersion, profile: event.profile,
        ...(Array.isArray(event.targetBonds) ? { targetBonds:strings(event.targetBonds) } : {}),
        boardSignature: boardSignature(event.board),
        locked: Array.isArray(event.locked) ? [...event.locked] : [],
        bondNames: event.ctx?.bondNames || {},
        bondChoices: [],
        portraits, unitMeta,
        summons: Array.isArray(event.summons) ? event.summons.map(s => ({ ownerUid:s.ownerUid, x:s.x, y:s.y })) : [],
        intel: intelFromEvent(event),
        progress: undefined, result: undefined, appliedPlan:undefined,
      };
      }
    case 'progress':
      return {
        ...next, status: 'running', message: '战术服务正在比较摆位…',
        profile: event.profile || next.profile,
        locked: Array.isArray(event.locked) ? [...event.locked] : next.locked,
        ...(Array.isArray(event.targetBonds) ? { targetBonds:strings(event.targetBonds) } : {}),
        progress: { done: numberOr(event.done), limit: numberOr(event.limit), seeds: numberOr(event.seeds), ...(typeof event.stage==='string'?{stage:event.stage}:{}) },
        result: event.done===0?undefined:next.result,appliedPlan:event.done===0?undefined:next.appliedPlan,
      };
    case 'partial':
    case 'result':
      {
      const result=summarizePlacement(event.result, next.bondNames, next.portraits, next.summons, next.unitMeta);
      return {
        ...next, status: type==='partial'?'running':'ready', message: type==='partial'?'推演中 · 暂定推荐':'',
        profile: event.profile || next.profile,
        locked: Array.isArray(event.locked) ? [...event.locked] : next.locked,
        ...(Array.isArray(event.targetBonds) ? { targetBonds:strings(event.targetBonds) } : {}),
        progress: type==='partial'?next.progress:undefined,appliedPlan:undefined,
        bondChoices:[...new Set([...(next.bondChoices || []),...result.bondChoices])],
        result,
      };
      }
    case 'released':
      return {...next,appliedPlan:undefined};
    case 'applied':
      if(!next.result||next.result.simulationOnly)return null;
      return {...next,status:'ready',appliedPlan:'guard',progress:undefined,message:'已应用参考方案，手动调整期间暂停重算',
        result:{...next.result,plans:[{key:'guard',label:'已应用方案',...score(event.score,next.portraits,next.result.targetBonds)}]}};
    case 'failure':
    case 'error':
      return { ...next, status: 'error', message: event.message || '战术推演失败', progress: undefined, result: undefined };
    case 'stopped':
      return { ...next, status: 'stopped', message: '战术推演已取消，可重新推演', progress: undefined, result: undefined };
    default:
      return null;
  }
}
