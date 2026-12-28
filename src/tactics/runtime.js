import { existsSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { recommend, verifyLayouts } from './placement.js';
import { loadGeometry, waveLanes } from './live-routes.js';
import { placeRoster, validBench, rosterBonds } from './roster.js';
import { createTacticalScore } from './tactical-score.js';
import { loadRoundLayerSupport, createRoundLayerEvaluator } from './round-layers.js';

const require = createRequire(import.meta.url);
const readJson = file => JSON.parse(readFileSync(file,'utf8'));
const assert = (ok, message) => { if (!ok) throw Error(message); };
const importFile = path => import(pathToFileURL(path).href);
const own = (obj,key) => obj && Object.hasOwn(obj,key) ? obj[key] : undefined;

export function layout(location) {
  assert(location, '未找到可用的 Arknights Live 运行目录');
  const base = resolve(location);
  const root = base.toLowerCase().endsWith('.exe') ? join(dirname(base),'resources') : base;
  const app = existsSync(join(root,'app','dist','engine','engine.js')) ? join(root,'app') : root;
  const sim = join(root,'vendor','stronghold-sim');
  const builder = join(root,'scripts','sim-spec-builder.mjs');
  assert(existsSync(builder) && existsSync(join(sim,'server','match','board.js')) &&
    existsSync(join(app,'data','versions.json')), '请使用含推演引擎的完整 Arknights Live v0.3.1 目录');
  return { root, app, sim, builder };
}

export function replayEngine(paths, file) {
  const load = name => require(join(paths.app, 'dist','engine',name+'.js'));
  const { readRecord } = load('record');
  const { LiveEngine } = load('engine');
  const { loadChessData } = load('chess');
  const { resolveChessData } = load('version');
  const record = readRecord(file);
  assert(record.header?.schema === 1 && record.header.app?.startsWith('arknights-live/') &&
    Number.isInteger(record.header.seat) && record.header.seat >= 1 && record.header.seat <= 4 &&
    record.frames?.length, '需要带有本席信息的 Arknights Live JSONL 回放');
  const data = resolveChessData(loadChessData(paths.app), record);
  return { engine:new LiveEngine(data,record.header.seat,true), frames:record.frames };
}

function commandPool(runtime, snapshot, gd, cards) {
  if (!snapshot?.bandId || !snapshot.commandEffectId || !gd.band(snapshot.bandId)) return [];
  const id = snapshot.commandEffectId;
  const player = {
    gd, bandId:snapshot.bandId, command:{bandId:snapshot.bandId, currentEffectId:id, records:{[id]:{used:0,round:snapshot.round}}},
    shop:{level:snapshot.shopLevel}, stats:{gold:snapshot.totalSpent ?? 0},
    bonds:Object.fromEntries((snapshot.bonds || []).map(b=>[b.id,b])),
    m:{round:snapshot.round,phase:runtime.phase.PREP,nextUid:()=>1,bondPlayable:b=>cards.some(c=>c.bonds.includes(b))},
    dirty() {}
  };
  // Ask the local simulator for its eligible set before shuffling. Server weights are unknown.
  let options = [];
  runtime.openDraft(player,'skill_change_1',{rng:{shuffle(list){ options=list; return list.slice(); }}});
  return options.map(row => row.desc?.match(/【([^】]+)】/)?.[1] || row.effectId);
}

export async function loadRuntime(paths, version) {
  assert(['V3_1','V3_1_1'].includes(version), '未验证的数据版本，请核对 Live 回放和推演引擎');
  const fromSim = p => importFile(join(paths.sim,p));
  const [builder,board,commands,constants,roundLayerSupport,geometry] = await Promise.all([
    importFile(paths.builder),fromSim('server/match/board.js'),fromSim('server/match/bandCommands.js'),
    fromSim('shared/constants.js'),loadRoundLayerSupport(paths),loadGeometry(fromSim)
  ]);
  const mods = await builder.loadSimModules(paths.sim);
  const spVersion = builder.versionToSpId(version);
  const raw = mods.getVersionData(spVersion);
  assert(raw.config && raw.chess && raw.stages && raw.items && raw.waves, '推演数据缺失');
  roundLayerSupport.registry = roundLayerSupport.makeRegistry(raw);
  const charNames = readJson(join(paths.app, 'data','char-names.zh_CN.json'));
  const ctx = { spVersion, raw, ds:new mods.DataSource(raw,null), gds:new Map() };
  const spec = builder.createSpecBuilder(mods);
  let pool;
  return {
    version, raw, ctx, spec, board, charNames, geometry,
    roundLayerSupport, handSize:constants.GEO.HAND_SIZE,
    phase:constants.PHASE, openDraft:commands.openSkillChangeDraft,
    get pool() {
      return pool ??= new mods.SimulationPool({data:raw,size:Math.max(1,Math.min(4,availableParallelism()-1)),timeoutMs:45000});
    },
    close:async()=>{ await pool?.close(); pool = null; }
  };
}

function asCard(runtime, rec, loadout) {
  const charId = loadout?.charId || rec.charId;
  const name = rec.isDiy || loadout?.charType === 1 ? own(runtime.charNames,charId) : rec.name;
  if (!name) return null;
  return { id:rec.chessId, baseId:rec.baseId || rec.chessId, name, charId,
    tier:rec.tier, bonds:loadout?.bondList?.length ? loadout.bondList : rec.bonds || [],
    elite:!!rec.isGolden, diy:!!rec.isDiy };
}

export function makeContext(runtime, entry) {
  const { raw } = runtime;
  const snap = entry.snapshot;
  const version = snap?.gameVersion || entry.gameVersion;
  assert(version === runtime.version, '局面与游戏数据版本不匹配');
  const mode = snap?.modeId || entry.modeId;
  const level = Object.hasOwn(entry,'term') ? entry.term : snap?.shopLevel;
  const {gd,modeFallback} = runtime.spec.getGameData(runtime.ctx,mode);
  const stock = new Map((entry.stock || []).map(row => [row.chessId,row]));
  const banned = new Map((entry.activeBans || []).map(b=>[b.id,new Set(b.keep)]));
  const cards = [];
  const index = new Map();
  for (const rec of Object.values(raw.chess)) {
    index.set(rec.identifier,rec);
    if (rec.isGolden || rec.isHidden || (!rec.visible && !rec.isDiy)) continue;
    const ld = stock.get(rec.chessId);
    if (rec.isDiy && !ld?.charId) continue;
    if (stock.size && !ld) continue;
    if (!stock.size && rec.bonds.some(b=>banned.has(b)&&!banned.get(b).has(rec.name))) continue;
    const card = asCard(runtime,rec,ld);
    if (card) cards.push(card);
  }
  const units = [];
  const roster = snap ? [...snap.board,...(snap.bench||[])] : (entry.visible || []);
  for (const u of roster) {
    const rec = u.chessId ? own(raw.chess,u.chessId) : index.get(u.code);
    if (!rec) continue;
    const card = asCard(runtime,rec,u.loadout || stock.get(rec.baseId));
    if (card) units.push({...card,uid:u.uid,name:u.name||card.name});
  }
  const items = Object.values(gd.shopItemsByTier).flat().map(id=>raw.items[id])
    .map(({name,tier})=>({name,tier}));
  let commands = [], warning = '';
  try { commands=commandPool(runtime, snap, gd, cards); }
  catch { warning='指令候选不完整'; }
  const bondNames = Object.fromEntries(Object.entries(raw.bonds).map(([k,v])=>[k,v.name]));
  return {
    level, cards, items, units, bondNames, commands,
    shop:entry.shop, offerOpen:entry.offerOpen,
    teammates:entry.teammates || [], inventory:entry.inventory || [],
    reward:gd.rewardOffer(), slots:modeFallback ? null : gd.shopSlots(level),
    rosterKnown:stock.size > 0 && !!entry.activeBans && !modeFallback, itemPoolKnown:!modeFallback,
    stockVerified:false, warning
  };
}

function build(runtime,snapshot) {
  const { spec,ctx,raw } = runtime;
  assert(snapshot && typeof snapshot.isSelf === 'boolean' && snapshot.phase === 'prep' && (snapshot.isFutureWave ?
  snapshot.round>snapshot.currentRound && snapshot.round<=13 : snapshot.round===snapshot.currentRound) && snapshot.gameVersion === runtime.version,
  '仅对本席或观战队友的普通回合休整期做推演');
  assert(Array.isArray(snapshot.board) && snapshot.board.length && snapshot.board.length <= 36, '没有有效上阵干员');
  assert(own(raw.stages,snapshot.mapId) && own(raw.config.modes,snapshot.modeId),'地图或难度未知');
  assert(snapshot.waveActions?.length && snapshot.waveActions.length <= 160 &&
    snapshot.waveActions.every(a=>Number.isInteger(a.index) && a.index >= 0 &&
      Number.isInteger(a.count) && a.count >= 1 && a.count <= 500 && own(raw.enemies,a.id)), '波次或敌人信息不完整');
  assert(snapshot.board.every(u=>own(raw.chess,u.chessId) && (u.items || []).every(id=>own(raw.items,id))),
    '阵容或装备数据不完整');
  const result = spec.buildSpecFromSnapshot(snapshot,ctx);
  const { unitMetaByUid, waveObj, spec:input } = result;
  assert(!result.modeFallback && unitMetaByUid.size === snapshot.board.length &&
    waveObj.actions.length === snapshot.waveActions.length, '推演引擎跳过了未知干员或波次，已停止比较');
  assert(input.players[0].units.filter(x=>x.kind==='token').length === (snapshot.summons||[]).length,
    '召唤物无法完整还原');
  return result;
}

function battleEvaluator(runtime,snapshot,original,base,roster,assumptions) {
  return async (board,seeds,abort) => {
    const candidate = board === original ? snapshot : placeRoster(snapshot,board);
    let bonds;
    if (candidate.bench !== snapshot.bench) {
      roster ??= rosterBonds(runtime,runtime.spec.getGameData(runtime.ctx,snapshot.modeId).gd,snapshot);
      bonds = roster.compute(candidate);
      candidate.bonds = Object.entries(bonds).map(([id,state])=>({id,...state}));
    }
    const current = board === original ? base : build(runtime,candidate);
    if (bonds) {
      const player = current.spec.players[0];
      assert(player.bench?.length===candidate.bench.length,'换人后备战区无法完整还原');
      // In particular, the deputy tier depends on elite variants, not count alone.
      player.bonds = bonds;
    }
    // Battle results contain IN_BATTLE layer gains only. Add the real content handlers for
    // <休整期结束时>/<战斗结束时>/<回合开始时>/<进入休整期时> so the stacking objective
    // counts the whole round, not just the fight.
    const roundLayers = createRoundLayerEvaluator(runtime.roundLayerSupport,current.gd,candidate,runtime.ctx.ds);
    const {spec,playerId} = current;
    const sampleSeeds = seeds.map(i=>i*1009 + snapshot.round*37 + snapshot.seat);
    const handles = sampleSeeds.map(seed=>runtime.pool.submit('battle',{
      spec:{ ...spec, seed }, players:[playerId]
    }));
    const cancel = () => { for (const h of handles) h.cancel(); };
    abort?.addEventListener('abort',cancel,{once:true});
    try {
      const runs = await Promise.all(handles.map(h=>h.promise));
      return runs.map((r,index)=>{
        const p = r.result?.perPlayer?.[playerId];
        assert(!r.crashed && !r.errors?.length && p && Array.isArray(p.leaked) && p.layerGains,
          '推演未正常结算，不参与排名');
        // roundLayers already commits battleResult.layerGains before replaying the
        // boundary hooks; its delta is the full round total. Do not add p.layerGains again.
        const round=roundLayers(p,sampleSeeds[index]);
        if (round.skippedChessRoll && assumptions) {
          const note='部分方案会随机获得干员，库存未知，未计入新干员可能触发的额外叠层（未知收益不等于零）';
          if (!assumptions.includes(note)) assumptions.push(note);
        }
        if (round.skippedEquipRoll && assumptions) {
          const note='部分方案会随机获得装备，结果未知，未计入随机装备可能触发的额外叠层（未知收益不等于零）';
          if (!assumptions.includes(note)) assumptions.push(note);
        }
        const leaked=p.leaked.filter(l=>l && l.counted !== false);
        const leakedEnemies={};
        for (const row of leaked) {
          const id=String(row.enemyKey||'');
          if (id) leakedEnemies[id]=(leakedEnemies[id]||0)+1;
        }
        return { support:snapshot.support,leaks:leaked.length,
          leakedEnemies,timeout:r.result?.reason==='timeout',
          gains:round.gains,byUnit:round.byUnit,byStage:round.byStage };
      });
    } catch(e) {
      cancel();
      throw e;
    } finally { abort?.removeEventListener('abort',cancel); }
  };
}

export function verify(runtime,snapshot,search,filters,signal,progress) {
  return verifyLayouts(search.scores,filters,battleEvaluator(runtime,snapshot),signal,progress);
}

// Offline audits replay already generated, legal candidates on matched or
// independent seeds. This helper is not exposed by the worker or preload.
export function evaluateLayoutSamples(runtime,snapshot,board,seeds,signal) {
  assert(Array.isArray(seeds)&&seeds.length>0&&seeds.length<=64&&
    seeds.every(n=>Number.isSafeInteger(n)&&n>0&&n<1000000),'校验种子无效');
  return battleEvaluator(runtime,snapshot)(board,seeds,signal);
}

/** Explain the leaks that the battle simulator actually produced for one scored layout. */
export function explainLeaks(score, raw) {
  if (!(score?.leaks > 0)) return null;
  const fmt = value => Number.isInteger(value) ? String(value) : String(Number(value.toFixed(1)));
  const enemyData = raw?.enemies || {};
  const top = Object.entries(score.leakedEnemies || {}).map(([id, avgCount]) => {
    const enemy = enemyData[id];
    return { id, name: enemy?.name || id, avgCount, flying: Boolean(enemy?.isFlyEnemy) };
  }).filter(row => row.avgCount > 0.01).sort((a, b) => b.avgCount - a.avgCount || a.name.localeCompare(b.name, 'zh-CN'));
  const timeoutRate = Number(score.timeoutRate) || 0;
  const flying = top.filter(row => row.flying).reduce((sum, row) => sum + row.avgCount, 0);
  let kind = 'leak', summary = `地面防线漏怪 · 均漏 ${fmt(score.leaks)} 只`;
  const details = [];
  if (timeoutRate >= 0.5) {
    kind = 'timeout'; summary = `超时没清完 · 均剩 ${fmt(score.leaks)} 只`;
    details.push(timeoutRate >= 1 ? '每次推演都到时限仍未清完。' : `${Math.round(timeoutRate * 100)}% 的推演到时限仍未清完。`);
  } else if (flying >= score.leaks * 0.5) {
    kind = 'air'; summary = `对空火力不足 · 飞行怪占均漏 ${Math.round(flying / score.leaks * 100)}%`;
    details.push(`飞行怪平均漏 ${fmt(flying)} 只。`);
  } else if (timeoutRate > 0) {
    kind = 'mixed'; summary = `部分超时 · 均漏 ${fmt(score.leaks)} 只`;
    details.push(`${Math.round(timeoutRate * 100)}% 的推演超时，其余是漏怪。`);
  } else {
    details.push('推演在时限前结束，漏怪发生在战斗过程中。');
  }
  if (top.length) details.push(`漏得最多：${top.slice(0, 4).map(row => `${row.name} 均${fmt(row.avgCount)}只`).join(' · ')}`);
  return { kind, summary, details, topLeaked: top.slice(0, 5), timeoutRate };
}

export async function analyze(runtime, snapshot, {profile='normal', locked=[], allowBench=true, targetBonds=[], signal, progress, staged=profile==='normal', onPartial, simulateOnly=false, onSamples}={}) {
  const base = build(runtime,snapshot);
  const { board:rules,raw } = runtime;
  const map = rules.buildDeployMap(raw.stages[snapshot.mapId], {
    deviceOverrides:base.spec.players[0].deviceOverrides, tileOverrides:base.spec.players[0].tileOverrides
  });
  const offset = rules.BOARD_ROWS_ABOVE_BOSS;
  const legal = new Map(), pins = new Set(locked), loadouts = new Map();
  const assumptions = [...base.assumptions];
  if(snapshot.teammateBands?.length||snapshot.modeId?.startsWith('mode_multi'))
    assumptions.push('叠层估计未计入协防战斗产生的额外收益');
  function register(unit) {
    const loaded = runtime.spec.buildUnitLoadoutFields(unit,raw,runtime.ctx.ds,snapshot.hasLoadouts);
    const body = loaded?.def?.raw;
    if (!body?.position) return false;
    loadouts.set(unit.uid,{uid:unit.uid,...loaded});
    const positions = rules.legalTiles(map,rules.positionClass(body));
    legal.set(unit.uid,positions.map(([r,c])=>({x:r-offset,y:c})));
    if (unit.locked) pins.add(unit.uid);
    return true;
  }
  for (const unit of snapshot.board) assert(register(unit),'无法确认干员的部署类型');
  const compact = snapshot.board.map(({uid,x,y,dir,name})=>({uid,x,y,dir,name}));
  const routes = waveLanes(base.spec,runtime.ctx.ds,runtime.geometry);
  const geometry = {...routes,offset,map,raw,geometry:runtime.geometry};
  const knownTargets = (Array.isArray(targetBonds)?targetBonds:[]).filter(id=>Object.hasOwn(raw.bonds,id));
  const tacticalScore = routes && createTacticalScore({...geometry,loadouts:[...loadouts.values()],
    player:base.spec.players[0],targetBonds:knownTargets});
  let bench = [], roster, scoreRoster;
  if (allowBench && !simulateOnly && snapshot.isSelf!==false && snapshot.bench?.length) {
    if (validBench(snapshot,runtime.handSize,raw) && snapshot.bench.every(register)) {
      bench = snapshot.bench.map(({uid,name,slot})=>({uid,name,slot})).sort((a,b)=>a.slot-b.slot);
      roster = rosterBonds(runtime,base.gd,snapshot);
      const units = [...snapshot.board,...snapshot.bench];
      const members = new Map(units.map(({uid})=>[uid,roster.members(uid)]));
      if (routes) scoreRoster = layout=>{
        const bonds = roster.compute(placeRoster(snapshot,layout));
        const team = layout.map(({uid})=>{
          const loaded = loadouts.get(uid);
          return {...loaded,fields:{...loaded.fields,bondList:members.get(uid)}};
        });
        return createTacticalScore({...geometry,loadouts:team,player:{units,bonds},compareRosters:true,targetBonds:knownTargets});
      };
    } else assumptions.push('备战区格位或干员数据不完整，本次仅调整场上干员');
  }
  const runEvaluate = battleEvaluator(runtime,snapshot,compact,base,roster,assumptions);
  // Optional offline validation observer. It receives copies and cannot alter
  // cached samples or add post-battle observations to the simulation input.
  const baseEvaluate = onSamples ? async(board,seeds,signal)=>{
    const runs=await runEvaluate(board,seeds,signal);
    onSamples(structuredClone({board,seeds,runs}));
    return runs;
  } : runEvaluate;
  // A selected, valid bond with no pilot gains still means zero, not "all bonds".
  const evaluate = knownTargets.length ? async (...args) => (await baseEvaluate(...args)).map(run=>({
    ...run,gains:{...Object.fromEntries(knownTargets.map(id=>[id,0])),...run.gains},
  })) : baseEvaluate;
  const metadata = {
    assumptions,count:base.scheduledCount,mapName:raw.stages[snapshot.mapId].name,
    tiles:[...map].map(([key,type])=>{const [row,y]=key.split(',').map(Number);return {x:row-offset,y,type};}),
  };
  if(simulateOnly||snapshot.isSelf===false){
    const {profiles,scoreRuns}=await import('./placement.js');
    const seeds=Array.from({length:profiles[profile].seeds},(_,i)=>i+1);
    const runs=await evaluate(compact,seeds,signal);
    signal?.throwIfAborted();
    const baseline={...scoreRuns(runs),board:compact,changes:0,swaps:0};
    return {...metadata,simulationOnly:true,baseline,guard:baseline,stack:baseline,balance:baseline,
      same:true,search:{iterations:0,scored:0,submitted:0},scores:[baseline],evaluated:1,seeds:seeds.length,simulations:runs.length,benchEvaluated:0};
  }
  const result = await recommend({board:compact, summons:snapshot.summons || [], legal, locked:pins,
    bench,full:bench.length===runtime.handSize,targetBonds,scoreRoster,evaluate,tacticalScore,profile,signal,progress,staged,
    onPartial:result=>onPartial?.({...result,...metadata})});
  for (const score of result.scores || []) {
    const diagnosis = explainLeaks(score, raw);
    if (diagnosis) score.diagnosis = diagnosis;
  }
  if (result.benchEvaluated) {
    const before = roster.compute(snapshot);
    if (snapshot.bonds.some(b=>before[b.id] && (b.count!==before[b.id].count || b.active!==before[b.id].active))) {
      assumptions.push('按现有干员和装备重算的盟约与快照不符，换人方案可能遗漏临时加成');
    }
    for (const score of result.scores) {
      if (!score.swaps) continue;
      const after = roster.compute(placeRoster(snapshot,score.board));
      score.bondChanges = Object.keys(before).filter(id=>before[id].tier!==after[id].tier)
        .map(id=>({id,from:before[id].tier,to:after[id].tier}));
    }
  }
  if (!routes) assumptions.push('路线信息不足，本次跳过战术评分和退火搜索');
  return { ...result, assumptions, count:base.scheduledCount, mapName:raw.stages[snapshot.mapId].name,
    tiles:[...map].map(([key,type])=>{const [row,y]=key.split(',').map(Number); return {x:row-offset,y,type};}) };
}
