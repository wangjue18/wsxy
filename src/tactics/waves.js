// Recommendations are tactical rules. Only the visible preparation state supplies availability.
const shield='不退者之盾', field='不退者力场', system='不退者卫护系统';
const fin='假想敌：鳍';
const counters = {
  '矩兽':['增加阻挡数，优先给前排',[field,'乌萨斯呼吸器',system]],
  [fin]:['让主阻挡手单带免晕盾，后方留人接替',[shield]],
  '假想敌：胄':['免疫晕眩，保护关键干员',[shield,system]]
};

// A later 鳍 changes what is safe to combine even while preparing for the first boss.
function finWarnings(entry) {
  const warnings=['诱导会打断阻挡，鳍可能开盾减伤并强化下次攻击。不退者之盾与不退者力场要分人带，避免合成不退者卫护系统。'];
  const carriers=entry.visible.filter(u=>u.gear?.includes(system));
  if (carriers.length) {
    const names=carriers.map(u=>u.name+(u.onBoard===false?'（备战席）':'')).join('、');
    warnings.push(names+'已带卫护系统。开技会诱导周围敌人，打鳍时换人或让诱导范围避开接敌点。');
  } else if (entry.inventory.some(i=>i.name===system)) {
    warnings.push('背包已有卫护系统，打鳍时先别装备。');
  }
  if (entry.visible.some(u=>u.name==='圣聆初雪'))
    warnings.push('圣聆初雪的「群山俯首」也有诱导，注意技能范围不要覆盖鳍。');
  return warnings;
}

export function prepareWaves(entry) {
  const waves=entry.waves||[];
  const avoidSystem=waves.some(w=>w.round>=entry.round && w.boss===fin);
  const tips=new Map();
  function add(round,reason,targets,warnings=[]) {
    if (!tips.has(reason)) {
      const choices=targets.filter(name=>!avoidSystem || name!==system).map(name=>{
        const unit=entry.visible.find(u=>u.name===name);
        const holder=entry.visible.find(u=>u.gear?.includes(name));
        const slot=!entry.offerOpen && entry.shop.find(s=>!s.sold && s.n===name);
        const status=unit?'已持有，请保留':holder?'已装备于'+holder.name:
          entry.inventory.some(i=>i.name===name)?'背包已有':slot?'商店第 '+(slot.i+1)+' 格':'留意获取';
        return name+'（'+status+'）';
      });
      tips.set(reason,{reason,choices,rounds:[],warnings});
    }
    tips.get(reason).rounds.push(round);
  }
  for (const w of waves) {
    if (w.round<entry.round) continue;
    if (w.type==='TIMES' || w.label==='频次') add(w.round,'频次怪 · 预留多段攻击干员',['承曦格雷伊']);
    if (Object.hasOwn(counters,w.boss)) {
      const [reason,items]=counters[w.boss];
      add(w.round,w.boss+' · '+reason,items,w.boss===fin?finWarnings(entry):[]);
    }
  }
  return {waves,tips:[...tips.values()]};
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
