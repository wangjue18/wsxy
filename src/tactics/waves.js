// Recommendations are tactical rules. Only the visible preparation state supplies availability.
const counters = {
  '矩兽':['增加阻挡数，优先给前排',['不退者力场','乌萨斯呼吸器','不退者卫护系统']],
  '假想敌：鳍':['免疫晕眩，保护关键干员',['不退者之盾','不退者卫护系统']],
  '假想敌：胄':['免疫晕眩，保护关键干员',['不退者之盾','不退者卫护系统']]
};

export function prepareWaves(entry) {
  const waves=entry.waves||[];
  const tips=new Map();
  function add(round,reason,targets) {
    if (!tips.has(reason)) {
      const choices=targets.map(name=>{
        const unit=entry.visible.find(u=>u.name===name);
        const holder=entry.visible.find(u=>u.gear?.includes(name));
        const slot=!entry.offerOpen && entry.shop.find(s=>!s.sold && s.n===name);
        const status=unit?'已持有，请保留':holder?'已装备于'+holder.name:
          entry.inventory.some(i=>i.name===name)?'背包已有':slot?'商店第 '+(slot.i+1)+' 格':'留意获取';
        return name+'（'+status+'）';
      });
      tips.set(reason,{reason,choices,rounds:[]});
    }
    tips.get(reason).rounds.push(round);
  }
  for (const w of waves) {
    if (w.round<entry.round) continue;
    if (w.type==='TIMES' || w.label==='频次') add(w.round,'频次怪 · 预留多段攻击干员',['承曦格雷伊']);
    if (Object.hasOwn(counters,w.boss)) {
      const [reason,items]=counters[w.boss];
      add(w.round,w.boss+' · '+reason,items);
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
