import { effects, forecast, upgrades } from './forecast.js';

const usesCarrier=new Set(['简易通讯机','拟态物质','信标','人事部记录','寻呼模块']);
const draws=new Set(['简易通讯机','拟态物质','三连发现','信标','一次性促销券','寻呼模块','紧急调度券']);

// Model only equal-weight draws over a known window. Keep duplicate shop slots.
// No estimated percentages for command rolls, mixed refreshes or unknown weights.
export function targetChance(result,wanted) {
  return anyTargetChance(result,new Set([wanted]));
}

export function planChance(name,result,plan) {
  if (!plan || !draws.has(name) || !['certain','conditional','open'].includes(result.status)) return null;
  const targets=new Set(name==='一次性促销券' ? plan.equipment : plan.wanted);
  return targets.size ? anyTargetChance(result,targets) : null;
}

function anyTargetChance(result,targets) {
  if (result.values) return result.values.some(x=>targets.has(x)) ? 1 : 0;
  let miss=1;
  for (const {values,take,repeat} of result.groups) {
    const n=values.length, hits=values.filter(x=>targets.has(x)).length;
    if (!hits || !take) continue;
    if (repeat && take>1) return null;
    for (let i=0;i<take;i++) miss*=Math.max(0,n-hits-i)/(n-i);
  }
  return 1-miss;
}

export function targetRoutes(ctx,wanted,upgrade=false) {
  if (!wanted) return [];
  const options=[];
  for (const name of effects) {
    if (!draws.has(name) && name!=='人事部记录') continue;
    const advanced=upgrade && upgrades.has(name);
    const targets=usesCarrier.has(name) ? ctx.units : [null];
    const seen=new Set();
    for (const unit of targets) {
      const res=forecast(name,ctx,unit?.uid,advanced);
      const matching=res.groups.filter(g=>g.values.includes(wanted));
      if (!res.values?.includes(wanted) && !matching.length) continue;
      const fallback=matching.length>0 && !matching.some(g=>g.take>0);
      const chance=name==='人事部记录' ? null : targetChance(res,wanted);
      const key=JSON.stringify([unit?.name,unit?.elite,res.status,chance,fallback,unit?.bonds]);
      if (seen.has(key)) continue;
      seen.add(key);
      const held=ctx.inventory?.some(i=>i.name===name && !!i.advanced===advanced) || false;
      const status=res.status==='open' && chance===1 ? 'inclusion' : res.status;
      options.push({name,advanced,held,status,uid:unit?.uid,carrier:unit?.name,elite:unit?.elite,chance,fallback});
    }
  }
  const rank={certain:0,conditional:1,inclusion:2,open:3};
  return options.sort((a,b)=>rank[a.status]-rank[b.status] || Number(b.held)-Number(a.held) ||
    Number(a.fallback)-Number(b.fallback) || (b.chance??-1)-(a.chance??-1));
}

export function optionCoverage(groups,observed) {
  if (!observed.length || groups.reduce((n,g)=>n+g.take,0)!==observed.length) return false;
  // A group with zero planned slots is explanatory only. A duplicate can use two
  // physical shop slots, but not a single card from a without-replacement offer.
  const left=groups.map(g=>({slots:g.take,pool:g.values.slice(),repeat:g.repeat}));
  function assign(i) {
    if (i===observed.length) return true;
    for (const g of left) {
      const idx=g.pool.indexOf(observed[i]);
      if (g.slots===0 || idx<0) continue;
      g.slots--;
      if (!g.repeat) g.pool.splice(idx,1);
      if (assign(i+1)) return true;
      if (!g.repeat) g.pool.splice(idx,0,observed[i]);
      g.slots++;
    }
    return false;
  }
  return assign(0);
}

export function compareForecast(result,outcome) {
  if (!Array.isArray(outcome) || outcome.length===0 || outcome.length>12 ||
      outcome.some(s=>typeof s!=='string' || !s)) return {kind:'unknown'};
  if (['certain','conditional'].includes(result.status) && result.values?.length) {
    return {kind:result.status,hit:JSON.stringify(result.values.toSorted())===JSON.stringify(outcome.toSorted())};
  }
  if (result.status==='open' && result.groups.length) {
    return {kind:'coverage',hit:optionCoverage(result.groups,outcome)};
  }
  return {kind:'unknown'};
}

// At no point does the prediction receive the later observation, alternate target,
// upgraded toggle or user-selected lineup. Only return counts to the renderer.
export function auditPredictions(rows,contextForEntry) {
  const report=new Map();
  for (const row of rows) {
    if (!row.effect || !effects.includes(row.effect)) continue;
    const key=row.effect+(row.advanced?' ★':'');
    if (!report.has(key)) report.set(key,{name:key,total:0,unknown:0,
      certain:{hit:0,n:0},conditional:{hit:0,n:0},coverage:{hit:0,n:0},misses:[]});
    const stat=report.get(key);
    stat.total++;
    let result;
    try {
      const before=contextForEntry(row.entry);
      if (before) result=forecast(row.effect,before,row.uid,!!row.advanced);
    } catch { /* A missing context does not turn an observation into a prediction. */ }
    const {kind,hit}=result ? compareForecast(result,row.outcome) : {kind:'unknown'};
    if (kind==='unknown') {stat.unknown++;continue;}
    stat[kind].n++;
    if (hit) stat[kind].hit++;
    else stat.misses.push(row.entry.round);
  }
  return [...report.values()];
}
