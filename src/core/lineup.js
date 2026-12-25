// Keep only planning fields from a StrongholdAssistant MatchRecord, never notes,
// remote IDs or credentials. Bad optional plans do not invalidate a match summary.
const clean = value => typeof value==='string' ? value.trim().slice(0,100) : '';
const list = (v,limit=128) => {
  if (v==null) return [];
  if (!Array.isArray(v) || v.length>limit) throw Error('阵容列表异常');
  return v;
};
const check = condition => { if (!condition) throw Error('阵容字段无效'); };
const round = n => Number.isInteger(n) && n>=1 && n<=100;
function stage(raw) {
  const seen=new Set();
  function member(m) {
    const name=clean(m.name);
    check(name && !seen.has(name)); seen.add(name);
    return {name,key:m.key===true,elite:m.elite===true,
      equipment:list(m.equipment,48).map(x=>({name:clean(x?.name),priority:x?.priority===true})).filter(x=>x.name)};
  }
  const members=list(raw.members).map(member);
  const groups=list(raw.groups,48).map(g=>{
    const candidates=list(g.members).map(member);
    check(Number.isInteger(g.need) && g.need>0 && g.need<candidates.length);
    return {need:g.need,members:candidates};
  });
  const goals=list(raw.goals).map(g=>({id:clean(g.id),level:g.level}))
    .filter(g=>g.id && [1,2].includes(g.level));
  return {name:clean(raw.name),members,groups,goals,equipment:list(raw.equipment).map(clean).filter(Boolean)};
}

export function normalizePlan(raw) {
  if (!raw || typeof raw!=='object') return null;
  try {
    const final=stage(raw);
    const stages=list(raw.stages,100).map(s=>{
      check(round(s.fromRound) && round(s.toRound) && s.toRound>=s.fromRound);
      return {...stage(s),from:s.fromRound,to:s.toRound};
    }).sort((a,b)=>a.from-b.from);
    check(stages.every((s,i)=>i===0 || s.from>stages[i-1].to));
    const upgrades=list(raw.upgrades,5).map(u=>({round:u.round,level:u.level})).sort((a,b)=>a.round-b.round);
    check(upgrades.every((u,i)=>round(u.round) && Number.isInteger(u.level) && u.level>=2 && u.level<=6 &&
      (!i || (u.round>upgrades[i-1].round && u.level>upgrades[i-1].level))));
    if (![final.members,final.groups,final.goals,final.equipment,stages,upgrades].some(a=>a.length)) return null;
    return {name:final.name || '未命名阵容',final,stages,upgrades};
  } catch {return null;}
}

// A linked record is a manual reference only. Never infer identity by time or operator name.
export function references(state,id) {
  const records=state?.records || [];
  const matched=id && records.some(r=>r.id===id && r.pluginId==='arknights-live');
  const link=matched && Object.values(state.groups||{}).find(g=>g.method==='manual' && g.ids.includes(id));
  const linked=link ? records.filter(r=>link.ids.includes(r.id)) : [];
  const plans=records.filter(r=>r.pluginId==='stronghold-assistant' && r.plan);
  const suggested=linked.filter(r=>r.pluginId==='stronghold-assistant' && r.plan);
  return {plans,suggested:suggested.length===1 ? suggested[0].id : '',
    battles:linked.filter(r=>r.pluginId==='ark-dps'),label:link?.label||''};
}

export function planAt(plan,round,ctx) {
  if (!plan) return null;
  const stage=plan.stages.find(s=>s.from<=round && round<=s.to) || plan.final;
  const owned=new Set(ctx.units.map(u=>u.name));
  const elite=new Set(ctx.units.filter(u=>u.elite).map(u=>u.name));
  const missing=[],promote=[],banned=[],groups=[],gear=new Map();
  const addGear=(name,priority=false)=>gear.set(name,priority || gear.get(name) || false);
  const pool=new Set(ctx.cards.map(c=>c.name));
  const active=m=>{
    for (const item of m.equipment) addGear(item.name,item.priority);
    if (owned.has(m.name)) {
      if (m.elite && !elite.has(m.name)) promote.push(m.name);
    } else if (ctx.rosterKnown && !pool.has(m.name)) banned.push(m.name);
    else missing.push(m);
  };
  stage.members.forEach(active);
  stage.equipment.forEach(name=>addGear(name));
  for (const g of stage.groups) {
    const have=g.members.filter(m=>owned.has(m.name));
    const left=Math.max(0,g.need-have.length);
    const candidates=g.members.filter(m=>!owned.has(m.name) && (!ctx.rosterKnown || pool.has(m.name)));
    groups.push({left,need:g.need,have:have.length,options:candidates.map(m=>m.name)});
    g.members.filter(m=>left || owned.has(m.name)).forEach(active);
  }
  missing.sort((a,b)=>Number(b.key)-Number(a.key));
  const equipment=[...gear.entries()].sort((a,b)=>Number(b[1])-Number(a[1])).map(([name])=>name);
  const wanted=[...missing.map(m=>m.name),...promote];
  const offers=ctx.offerOpen ? [] : (ctx.shop||[]).filter(s=>!s.sold &&
    (s.kind==='char' ? wanted.includes(s.n) : s.kind==='item' && gear.has(s.n)));
  const upgrade=plan.upgrades.findLast(u=>u.round<=round);
  return {name:plan.name,phase:stage===plan.final?'成型阵容':stage.name || stage.from+'–'+stage.to+' 回合',
    missing,promote,banned,groups,equipment,wanted,offers,goals:stage.goals,
    upgrade:upgrade && Number.isInteger(ctx.level) && ctx.level<upgrade.level ? upgrade.level : null};
}
