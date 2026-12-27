import {shortlistStages} from './staged.js';
import {afterSupport} from './review.js';
import {anneal} from './anneal.js';
import {substitutions} from './substitutions.js';
// Positions use Live's own x (up), y (right), dir=0/1/2/3. Identity is always the entity UID.
const cell = p => p.x + ',' + p.y;
const signature = board => board.map(p => [p.uid, p.x, p.y, p.dir].join(':')).join('|');
const moved = (a, b) => a.uid !== b.uid || a.x !== b.x || a.y !== b.y || a.dir !== b.dir;
const validPos = p => Number.isInteger(p.x) && Number.isInteger(p.y);
const DIR = [[1,0],[0,1],[-1,0],[0,-1]];

export const profiles = Object.freeze({
  quick: { boards: 12, seeds: 10 },
  normal: { boards: 32, seeds: 12 },
  deep: { boards: 72, seeds: 16 }
});
export const DEFAULT_PROFILE = 'normal';

function boardRules(board, legal, summons, locked, bench) {
  const fixed = new Set([...locked, ...summons.map(s => s.ownerUid)]);
  const occupied = new Set(summons.map(cell));
  const ids = new Set();
  if (!board.length || board.length > 36 || summons.some(p => !validPos(p)) ||
      occupied.size !== summons.length) throw Error('棋盘为空或召唤物位置有冲突');
  const cells = new Map();
  for (const unit of board) {
    if (!Number.isSafeInteger(unit.uid) || ids.has(unit.uid) || !validPos(unit) ||
        !Number.isInteger(unit.dir) || !DIR[unit.dir] || occupied.has(cell(unit))) {
      throw Error('棋盘存在重复实体、重叠或无效朝向');
    }
    ids.add(unit.uid);
    occupied.add(cell(unit));
    const options = legal.get(unit.uid);
    if (!options?.length || options.some(p => !validPos(p))) throw Error('缺少可靠的部署格信息');
    const keys = new Set(options.map(cell));
    if (!keys.has(cell(unit))) throw Error('现有位置与地图地形不符，请核对地图版本或地形变化');
    cells.set(unit.uid, keys);
  }
  const slots = new Set();
  for (const {uid,slot,locked} of bench) {
    const options = legal.get(uid) || [];
    if (!Number.isSafeInteger(uid) || ids.has(uid) || !Number.isInteger(slot) || slot<0 ||
        slots.has(slot) || options.some(p=>!validPos(p))) throw Error('备战区实体或格位异常');
    ids.add(uid);
    slots.add(slot);
    if (locked) fixed.add(uid);
    cells.set(uid,new Set(options.map(cell)));
  }
  if (summons.some(p => !board.some(u=>u.uid===p.ownerUid))) throw Error('无法匹配召唤物的拥有者');
  return { fixed, cells, blocked: new Set(summons.map(cell)) };
}

// Enumerate legal rotations, displacements and bilateral swaps. Mix nearby and distant
// changes across all units, then refine the Live leaders in a second pass.
function* neighbors(board, legal, rules, offset) {
  const occupied = new Map(board.map((p,i) => [cell(p), i]));
  const queues = [];
  for (const [index, unit] of board.entries()) {
    if (rules.fixed.has(unit.uid)) continue;
    const turns = [1,3,2].map(delta => ({ ...unit, dir: (unit.dir + delta) % 4 }));
    const moves = [], swaps = [];
    const dist = p => Math.abs(unit.x - p.x) + Math.abs(unit.y - p.y);
    const ordered = legal.get(unit.uid).filter(t => cell(t) !== cell(unit) && !rules.blocked.has(cell(t)))
      .sort((a,b) => dist(a) - dist(b) || a.y - b.y || a.x - b.x);
    for (const p of ordered) {
      const other = occupied.get(cell(p));
      if (other !== undefined) {
        const peer = board[other];
        if (other < index || rules.fixed.has(peer.uid) || !rules.cells.get(peer.uid).has(cell(unit))) continue;
        swaps.push([other,{ ...unit, x:p.x, y:p.y },{ ...peer, x:unit.x, y:unit.y }]);
      } else {
        moves.push({ ...unit, x:p.x, y:p.y });
      }
    }
    const queue = [];
    for (let k=0; k < Math.max(turns.length,moves.length,swaps.length); k++) {
      const tile = moves[k % 2 === 0 ? k/2 : moves.length - (k+1)/2];
      if (k < moves.length && tile) queue.push([index, tile]);
      if (k < swaps.length) queue.push(swaps[k]);
      if (k < turns.length) queue.push([index, turns[k]]);
    }
    for (const turn of [1,3,2]) for (const tile of moves) queue.push([index,{ ...tile, dir:(tile.dir+turn)%4 }]);
    if (queue.length) {
      const n = (index + offset) % Math.min(3, queue.length);
      queues.push({ index, queue: queue.slice(n).concat(queue.slice(0,n)) });
    }
  }
  const width = Math.max(0,...queues.map(q => q.queue.length));
  for (let i=0; i<width; i++) for (const { index, queue } of queues) {
    if (!queue[i]) continue;
    const [other, unit, peer] = queue[i];
    const next = board.slice();
    next[index] = unit;
    if (peer) next[other] = peer;
    yield next;
  }
}

export function scoreRuns(runs) {
  if (!runs.length) throw Error('没有有效推演样本');
  const gains = new Map();
  const byUnit = new Map(), byStage = new Map();
  const breakdown = (target,value) => {
    if (value == null) return;
    if (typeof value !== 'object' || Array.isArray(value)) throw Error('叠层归因数据异常');
    for (const [key,row] of Object.entries(value)) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) throw Error('叠层归因数据异常');
      const acc = target.get(key) || new Map();
      for (const [bond,gain] of Object.entries(row)) {
        if (!Number.isFinite(gain) || gain < 0) throw Error('叠层归因数据异常');
        acc.set(bond,(acc.get(bond) || 0) + gain);
      }
      target.set(key,acc);
    }
  };
  let leaks = 0, layers = 0, worst = 0, clear = 0, timeouts = 0;
  const leakedEnemies = new Map();
  for (const run of runs) {
    if (!Number.isSafeInteger(run.leaks) || run.leaks < 0 || !run.gains ||
        typeof run.gains !== 'object' || Array.isArray(run.gains)) throw Error('推演缺少有效结算数据');
    leaks += run.leaks;
    worst = Math.max(worst,run.leaks);
    if (run.leaks === 0) clear++;
    for (const [bond, gain] of Object.entries(run.gains)) {
      if (!Number.isFinite(gain) || gain < 0) throw Error('盟约结算异常');
      gains.set(bond, (gains.get(bond) || 0) + gain);
      layers += gain;
    }
    breakdown(byUnit,run.byUnit);
    breakdown(byStage,run.byStage);
    if(run.timeout===true) timeouts++;
    if(run.leakedEnemies!=null){
      if(typeof run.leakedEnemies!=='object'||Array.isArray(run.leakedEnemies)) throw Error('漏怪归因数据异常');
      for(const [id,count] of Object.entries(run.leakedEnemies)){
        if(!Number.isFinite(count)||count<0) throw Error('漏怪归因数据异常');
        leakedEnemies.set(id,(leakedEnemies.get(id)||0)+count);
      }
    }
  }
  const n = runs.length;
  const remaining=afterSupport(runs[0].support,runs.map(r=>r.leaks));
  const average = table => Object.fromEntries([...table].map(([key,row]) =>
    [key,Object.fromEntries([...row].map(([id,v]) => [id,v/n]))]));
  return { ...(remaining===null?{}:{remaining}),leaks:leaks/n, layers:layers/n, worst, clear:clear/n,
    byBond:Object.fromEntries([...gains].map(([id,v]) => [id,v/n])),
    ...(byUnit.size?{byUnit:average(byUnit)}:{}), ...(byStage.size?{byStage:average(byStage)}:{}),
    ...(leakedEnemies.size?{leakedEnemies:Object.fromEntries([...leakedEnemies].map(([id,count])=>[id,count/n]))}:{}),
    ...(timeouts?{timeoutRate:timeouts/n}:{}) };
}

const fewestEdits = (a,b) => (a.swaps || 0)-(b.swaps || 0) || a.changes-b.changes;
const guardOrder = (a,b) => a.leaks-b.leaks || a.worst-b.worst || b.layers-a.layers || fewestEdits(a,b);
export const riskCaps = Object.freeze(['any','baseline','guard','worst','both']);

export function meetsRiskCap(score,baseline,guard,cap) {
  switch (cap) {
    case 'any': return true;
    case 'guard': return score.leaks <= guard.leaks;
    case 'baseline': return score.leaks <= baseline.leaks;
    case 'worst': return score.worst <= baseline.worst;
    case 'both': return score.leaks <= baseline.leaks && score.worst <= baseline.worst;
    default: throw Error('无效的摆位筛选条件');
  }
}
export function targetGain(score,bond) {
  if (Array.isArray(bond)) return bond.length
    ? bond.reduce((sum,id)=>sum+(Object.hasOwn(score.byBond || {},id) ? score.byBond[id] : 0),0)
    : score.layers;
  return bond ? (Object.hasOwn(score.byBond,bond) ? score.byBond[bond] : 0) : score.layers;
}

export function rankLayouts(scores,{bond='',bonds=[],cap='any'}={},display=true) {
  if (!scores.length || !riskCaps.includes(cap)) throw Error('无效的摆位筛选条件');
  if (bond && !scores.some(s=>Object.hasOwn(s.byBond,bond))) throw Error('所选盟约在当前搜索中无记录');
  if (bonds.some(id=>typeof id!=='string'||!scores.some(s=>Object.hasOwn(s.byBond,id)))) throw Error('所选盟约在当前搜索中无记录');
  const guard = scores.toSorted(guardOrder)[0];
  const target=bonds.length?bonds:(bond?[bond]:[]);
  const gain = score=>targetGain(score,target);
  // With effective bonds selected, unselected layers must not win tie-breaks.
  // Keep total layers only for the default all-bond objective.
  const order = (a,b)=>gain(b)-gain(a) || a.leaks-b.leaks || a.worst-b.worst || (target.length?0:b.layers-a.layers);
  const ranked = scores.filter(s=>meetsRiskCap(s,scores[0],guard,cap)).sort((a,b)=>order(a,b) || fewestEdits(a,b));
  const best = ranked[0];
  const stack = ranked.find(x=>x!==guard && x.swaps===best.swaps && order(x,best)===0 && (display || x.changes===best.changes)) || best;
  // Minimize the larger relative sacrifice between the two feasible extremes.
  const safe=ranked.toSorted(guardOrder)[0];
  const loss=s=>Math.max(
    (s.leaks-safe.leaks)/(best.leaks-safe.leaks || 1),
    (gain(best)-gain(s))/(gain(best)-gain(safe) || 1)
  );
  const balance=ranked.toSorted((a,b)=>loss(a)-loss(b) || (target.length?fewestEdits(a,b):guardOrder(a,b)))[0];
  return { guard, stack, balance, same:guard === stack, eligible:ranked.length, bond, bonds:target, cap,
    alternative:guard === stack ? ranked[1] || null : null };
}

// Compare a pre-selected baseline and recommendations on a fresh, fixed set of
// seeds. Do not promote a new winner using these samples or mix in search runs.
export async function verifyLayouts(scores,filters,evaluate,signal,progress=()=>{}) {
  const {guard,stack,balance,same,alternative}=rankLayouts(scores,filters);
  const selected=[['baseline',scores[0]],['guard',guard]];
  if (!same) selected.push(['stack',stack]);
  else if (alternative) selected.push(['alternative',alternative]);
  selected.push(['balance',balance]);
  const seeds=Object.freeze(Array.from({length:20},(_,i)=>1001+i));
  const cache=new Map(), results={};
  const total=new Set(selected.map(([,s])=>signature(s.board))).size;
  progress({done:0,total,seeds:seeds.length});
  for (const [id,score] of selected) {
    signal?.throwIfAborted();
    const key=signature(score.board);
    if (!cache.has(key)) {
      const runs=await evaluate(score.board,seeds,signal);
      signal?.throwIfAborted();
      if (runs.length!==seeds.length) throw Error('复测样本不足');
      cache.set(key,scoreRuns(runs));
      progress({done:cache.size,total,seeds:seeds.length});
    }
    results[id]=cache.get(key);
  }
  return {results,seeds:seeds.length,total};
}

export async function recommend({ board, summons = [], legal, locked = [], profile = DEFAULT_PROFILE,
  bench = [], full = false, targetBonds = [], scoreRoster, evaluate, tacticalScore, signal, staged = false, onPartial = () => {}, progress = () => {} }) {
  if (!Object.hasOwn(profiles, profile)) throw Error('未知推演档位');
  const { boards:limit, seeds:n } = profiles[profile];
  const rules = boardRules(board, legal, summons, locked, bench);
  const seeds = Object.freeze(Array.from({length:n},(_,i) => i+1));
  const pilot = staged ? Math.min(4,n) : n;
  const searchSeeds = seeds.slice(0,pilot);
  const seen = new Set(), scores = [], samples = new Map();
  let simulations = 0;
  const requestedTargets=[...new Set((Array.isArray(targetBonds)?targetBonds:[]).filter(id=>typeof id==='string'))];
  const targets = (rows=scores) => requestedTargets.filter(id=>rows.some(s=>Object.hasOwn(s.byBond,id)));
  const summarize = (rows,partial=false) => ({
    baseline:rows[0],...rankLayouts(rows,{bonds:targets(rows)}),targetBonds:targets(rows),scores:rows,
    evaluated:rows.length,benchEvaluated:rows.filter(s=>s.swaps).length,
    seeds:partial?pilot:n,provisional:partial,pilotSeeds:pilot,simulations,
  });
  async function sample(candidate) {
    signal?.throwIfAborted();
    const key = signature(candidate);
    if (seen.has(key)) return;
    seen.add(key);
    const runs = await evaluate(candidate, searchSeeds, signal);
    signal?.throwIfAborted();
    if (runs.length !== searchSeeds.length) throw Error('推演样本数量不一致，无法比较');
    const stats = scoreRuns(runs);
    const swaps = candidate.filter((p,i)=>p.uid!==board[i].uid).length;
    const score = { ...stats, board:candidate, swaps, changes:candidate.filter((p,i) => moved(p, board[i])).length };
    scores.push(score);samples.set(score,runs);simulations+=runs.length;
    progress({ done:scores.length, limit, seeds:pilot, stage:staged?'screen':'full', simulations });
    if(staged&&scores.length>=4&&scores.length%4===0)onPartial(summarize([...scores],true));
  }
  await sample(board);
  const movable = board.filter(u=>!rules.fixed.has(u.uid)).length;
  const localBudget = Math.min(movable,Math.floor(limit/2));
  // Protect the first round of small edits on crowded boards. Still allow one
  // proposal per goal in quick mode and leave room for Live-guided refinement.
  let initialLimit = Math.ceil(limit * .65);
  let search, reserve = [];
  if (tacticalScore) {
    // Leave room for the original local sampler and Live-driven refinement.
    const {boards,leaders,iterations,scored} = await anneal({
      board, legal, rules, profile, score:tacticalScore, signature, signal, limit:limit-1
    });
    const quota = profile==='quick' ? leaders :
      Math.min(initialLimit-1-localBudget,Math.floor((initialLimit-1)*0.75));
    for (const candidate of boards.slice(0,quota)) await sample(candidate);
    reserve = boards.slice(quota);
    search = {iterations,scored,submitted:scores.length-1};
    initialLimit = Math.max(initialLimit,scores.length+localBudget);
  }
  // Share the existing Live budget. Keep the baseline, annealing leaders,
  // local edits and at least two places for refining real battle winners.
  if (bench.length && movable) {
    const proposals = await substitutions({board,bench,full,legal,rules,profile,scoreRoster,signal});
    const before = scores.length;
    for (const candidate of proposals) await sample(candidate);
    initialLimit = Math.min(limit-2,initialLimit+Math.ceil((scores.length-before)/2));
  }
  const initial = neighbors(board, legal, rules, 0);
  for (const candidate of initial) {
    if (scores.length >= initialLimit) break;
    await sample(candidate);
  }
  const validTargets=targets();
  const { guard, stack, balance } = rankLayouts(scores,{bonds:validTargets},false);
  const sources = [neighbors(guard.board, legal, rules, 1)];
  if (guard !== stack) sources.push(neighbors(stack.board, legal, rules, 2));
  if (balance!==guard && balance!==stack) sources.push(neighbors(balance.board,legal,rules,3));
  while (scores.length < limit && sources.length) {
    const it = sources.shift();
    const next = it.next();
    if (next.done) continue;
    await sample(next.value);
    sources.push(it);
  }
  // Tight terrain or many pins can exhaust the one-step neighborhoods early.
  const before = scores.length;
  for (const candidate of reserve) {
    if (scores.length >= limit) break;
    await sample(candidate);
  }
  if (search) search.submitted += scores.length-before;
  const screened=scores.length;
  let complete=scores;
  if(staged&&pilot<n){
    onPartial(summarize([...scores],true));
    const targetTieOrder=validTargets.length
      ? (a,b)=>targetGain(b,validTargets)-targetGain(a,validTargets) || fewestEdits(a,b)
      : guardOrder;
    const finalists=shortlistStages(scores,samples,{
      gain:score=>targetGain(score,validTargets),guardOrder,tieOrder:targetTieOrder,
      minimum:Math.min(8,scores.length),maximum:Math.min(16,scores.length),
    });
    complete=[];
    for(const score of finalists){
      signal?.throwIfAborted();
      const extra=await evaluate(score.board,seeds.slice(pilot),signal);
      signal?.throwIfAborted();
      if(extra.length!==n-pilot)throw Error('精评样本不足');
      simulations+=extra.length;
      complete.push({...score,...scoreRuns([...samples.get(score),...extra])});
      progress({done:complete.length,limit:finalists.length,seeds:n,stage:'finalize',simulations,screened});
    }
  }
  return {...summarize(complete),evaluated:screened,screened,finalists:complete.length,
    benchEvaluated:scores.filter(s=>s.swaps).length,simulations,pilotSeeds:pilot,search};
}
