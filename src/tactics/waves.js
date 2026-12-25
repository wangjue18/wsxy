import {bosses,types,encounters,fin,system,shield,field} from './counters.js';

// Distinguish copies when an unsafe item is attached to just one of them.
function unitLabel(entry,unit) {
  const duplicate=entry.visible.some(u=>u!==unit && u.name===unit.name);
  return unit.name+(duplicate && Number.isSafeInteger(unit.uid)?' #'+unit.uid:'');
}

// A later 鳍 changes what is safe to combine even while preparing for the first boss.
function finWarnings(entry) {
  const warnings=['诱导会打断阻挡，鳍可能开盾减伤并强化下次攻击。不退者之盾与不退者力场同时持有时会自动合成不退者卫护系统，不能靠分给不同干员规避；若不想触发诱导，打鳍前别凑齐两件，已有其中一件就别再拿另一件。'];
  const holders=item=>entry.visible.filter(u=>u.gear?.includes(item))
    .map(u=>unitLabel(entry,u)+(u.onBoard===false?'（备战席）':'')).join('、');
  const forceField=holders('不退者力场');
  if (forceField) warnings.push(forceField+'已带力场，再获得不退者之盾会自动合成卫护系统；分给其他干员也一样会合成。');
  const carriers=holders(system);
  if (carriers) {
    warnings.push(carriers+'已带卫护系统。开技会诱导周围敌人，打鳍时换人或让诱导范围避开接敌点。');
  } else if (entry.inventory.some(i=>i.name===system)) {
    warnings.push('背包已有卫护系统，打鳍时先别装备。');
  }
  if (entry.visible.some(u=>u.name==='圣聆初雪'))
    warnings.push('圣聆初雪的「群山俯首」也有诱导，注意技能范围不要覆盖鳍。');
  return warnings;
}

// Show only usable preparation information. A visible card or shop slot takes
// precedence over an incomplete roster. No later replay state is consulted.
function choicesFor(entry,ctx,avoidSystem,shopTargets) {
  const roster=new Map((ctx?.cards||[]).map(c=>[c.name,c]));
  const shop=entry.offerOpen ? [] : (entry.shop||[]).filter(s=>s && !s.sold && Number.isInteger(s.i) && s.i>=0);
  const recipes=new Map([[system,'盾与力场合成'],['天马之耀','天马之枪与天马之盔合成']]);
  const owned=name=>entry.visible.some(u=>u.gear?.includes(name)) || entry.inventory.some(i=>i.name===name);
  const companion=new Map([[shield,field],[field,shield]]);
  return (round,units=[],items=[],againstFin=false)=>{
    const choices=[];
    for (const name of [...items,...units]) {
      let label=name;
      if (avoidSystem && (name===system || (companion.has(name) && owned(companion.get(name))))) continue;
      const item=items.includes(name);
      const slot=shop.find(s=>s.n===name && (!s.kind || s.kind===(item?'item':'char')));
      let status;
      if (item) {
        const holder=entry.visible.find(u=>u.gear?.includes(name));
        if (holder) status='已装备于'+unitLabel(entry,holder)+(holder.onBoard===false?' · 备战席':'');
        else if (entry.inventory.some(i=>i.name===name)) status='背包已有';
      } else {
        const held=entry.visible.filter(u=>u.name===name);
        const unit=held.find(u=>!againstFin || !u.gear?.includes(system));
        if (held.length && !unit) continue;
        if (unit) {
          label=unitLabel(entry,unit);
          status=unit.onBoard===false?'备战席，建议保留':unit.onBoard?'已上阵':'已持有，请保留';
        } else if (!slot && ctx?.rosterKnown && !roster.has(name)) continue;
      }
      if (!status && slot) {
        status='商店第 '+(slot.i+1)+' 格';
        if (!shopTargets.has(name)) shopTargets.set(name,{name,slot:slot.i+1,round});
      }
      const tier=roster.get(name)?.tier;
      if (!status && tier>ctx?.level) status=tier+' 本再留意';
      choices.push(label+'（'+(status||recipes.get(name)||'留意获取')+'）');
    }
    return choices;
  };
}

const labels=new Map([['飞行','FLY'],['频次','TIMES'],['元素','ELEMENT'],['持续','DOT'],
  ['隐匿','INVISIBLE'],['折射','REFLECTION'],['致命','CRITIC'],['复苏','REBORN']]);
function waveKey(w) {
  if (w.boss) return w.boss.trim().replace(/^假想敌[:：]\s*/,'假想敌：');
  return w.type || labels.get(w.label);
}

export function prepareWaves(entry,ctx) {
  const waves=entry.waves||[];
  const upcoming=waves.filter(w=>w.round>=entry.round).sort((a,b)=>a.round-b.round);
  if (!upcoming.length) return {waves,tips:[],shopTargets:[]};
  entry={visible:[],inventory:[],...entry};
  const avoidSystem=upcoming.some(w=>waveKey(w)===fin);
  const tips=new Map(), shopTargets=new Map();
  const wearing=item=>entry.visible.filter(u=>u.gear?.includes(item)).map(u=>u.name).join('、');
  const choices=choicesFor(entry,ctx,avoidSystem,shopTargets);
  for (const w of upcoming) {
    const key=waveKey(w);
    const boss=w.boss && Object.hasOwn(bosses,key);
    const rule=boss ? bosses[key] : !w.boss && Object.hasOwn(types,key) ? types[key] : null;
    const enemies=new Set(w.enemies?.map(e=>e.name));
    const matches=w.boss ? [] : encounters.filter(([names])=>names.some(n=>enemies.has(n)));
    if (!rule && !matches.length) continue;
    const group=rule || 'specific';
    if (!tips.has(group)) {
      const reason=boss ? key+' · '+rule.title : rule?.title || '按具体敌人备战';
      const warnings=key===fin ? finWarnings(entry) : [];
      const advice=rule?.advice||'';
      tips.set(group,{reason,advice,rounds:[],warnings,notes:[],
        choices:rule?choices(w.round,rule.units,rule.items,key===fin):[]});
    }
    const tip=tips.get(group);
    tip.rounds.push(w.round);
    function note(text,units,items) {
      const old=tip.notes.find(n=>n.text===text);
      if (old) old.rounds.push(w.round);
      else tip.notes.push({text,rounds:[w.round],choices:choices(w.round,units,items)});
    }
    if (w.round===15 && rule?.hidden) note(rule.hidden);
    if (key==='INVISIBLE') {
      const arcane=entry.snapshot?.bonds?.find(b=>b?.id==='arcaneShip');
      if (arcane?.active && arcane.count>=3) note('当前已达三奥术，检查奥术干员的攻击范围是否覆盖隐匿怪路线。');
    }
    if (key===fin || key==='矩兽' || enemies.has('假想敌：影役')) {
      const names=wearing('雪祀之衣');
      if (names) note(names+'携带雪祀之衣，阻挡数减 1。安排其接敌前先检查剩余阻挡数。');
    }
    if (enemies.has('逐腐兽') || enemies.has('疯狂的逐腐兽')) {
      const names=wearing('虹彩活血饮料');
      if (names) note(names+'携带虹彩活血饮料，无法接受治疗。避免让其单独接逐腐兽。');
    }
    for (const [,text,units,items] of matches) note(text,units,items);
  }
  return {waves,tips:[...tips.values()],shopTargets:[...shopTargets.values()]};
}

export function battleSnapshot(entry,target=entry.round) {
  const s=entry.snapshot;
  if (target===entry.round) return s;
  const wave=entry.waves?.find(w=>w.round===target);
  if (!s || target<=entry.round || target>13 || wave?.boss || !wave?.actions.length)
    throw Error('缺少可预演的未来普通波次');
  return {...s,round:target,isFutureWave:true,waveActions:wave.actions,
    currentEnemyEffects:s.enemyEffects,enemyEffects:[],extraEnemies:[],hasExtraEnemiesSync:false,
    cmdUses:[],bounties:[],roundStats:{refreshes:0,buys:0,sells:0,spent:0,gainedChess:0,arts:0}};
}
