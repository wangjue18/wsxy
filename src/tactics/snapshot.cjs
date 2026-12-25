// Runs on the assistant's side. Only copy the local preparation view and combat inputs.
// No transport frames, profiles, game account IDs, paths or authentication fields are exported.
function preview(s) {
  const plan=new Map((s.wavePlan||[]).map(w=>[w.round,w]));
  if (s.wave?.round===s.round && !plan.has(s.round)) plan.set(s.round,s.wave);
  for (const [round,planned] of [[14,s.plannedBosses?.normal],[15,s.plannedBosses?.hidden]]) {
    const boss=round===s.round && s.boss?.round===round && s.boss.name ? s.boss : planned;
    if (boss) plan.set(round,{...plan.get(round),round,boss});
  }
  return [...plan.values()].sort((a,b)=>a.round-b.round).map(w=>({
    round:w.round,type:w.enemyType||'',label:w.enemyTypeName||'',boss:w.boss?.name||'',
    enemies:(w.enemies||[]).map(({name,count})=>({name,count})),
    actions:(w.actions||[]).map(({id,index,count})=>({id,index,count}))
  }));
}
function capture(engine) {
  const s = engine.current;
  const seat = s.mySeat;
  if (s.phase !== 'prep' || !(s.round > 0) || !seat || (s.viewingSeat && s.viewingSeat !== seat)) return null;
  const sim = engine.buildSimSnapshot();
  const snapshot = sim ? { ...sim, actualBattle:null } : null;
  const stock = engine.getPlayerLoadouts(seat).map(({ chessId, charId, charType, bondList }) =>
    ({ chessId, charId, charType, bondList }));
  const visible = [...s.board, ...s.bench].map((u,i) => ({ uid:u.id, name:u.n, code:u.c, onBoard:i<s.board.length, gear:u.eqn?.slice()||[] }));
  const { shop, term, gold, round, gameVersion, modeId, mapId } = s;
  return {
    schema:'wsyx.tactics/1', round, seat, gameVersion, modeId, mapId, term, gold,
    snapshot, visible, stock, waves:preview(s),
    shop: shop.map(({i,n,kind,p}) => ({i,n,kind,p})),
    offerOpen: !!s.options || (shop.length > 0 && shop.every(x=>x.p === 0)),
    options: s.options?.slice() || [],
    commandChoices: (s.commandChoices || []).map(x => x.name),
    inventory: s.beq.map(x => ({ id:x.id, name:x.full || x.n, advanced:x.gold })),
    support:(s.assistances||[]).filter(a=>a.round<round && a.status==='settled' && a.hasSettlement)
      .map(a=>({round:a.round,players:a.players.filter(p=>p.seat===seat)
        .map(({seat,leaks,caught,finalLeaks,timeoutLeaks})=>({seat,leaks,caught,finalLeaks,timeoutLeaks})),
        status:a.status,hasSettlement:true})),
    teammates:s.players.filter(p=>p.seat!==seat).map(p=>({
      seat:p.seat, hp:p.hp,
      counts:Object.fromEntries(p.covenants.map(b=>[b.id,b.count]))
    })),
    activeBans: s.banPool?.source === 'battle' ? s.banPool.bonds.map(b =>
      ({ id:b.id, keep:b.survivors.map(u=>u.name) })) : null
  };
}
module.exports = { capture };
