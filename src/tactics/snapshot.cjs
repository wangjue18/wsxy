// Runs on the assistant's side. Only copy the local preparation view and combat inputs.
// No transport frames, profiles, game account IDs, paths or authentication fields are exported.
function capture(engine) {
  const s = engine.current;
  const seat = s.mySeat;
  if (s.phase !== 'prep' || !(s.round > 0) || !seat || (s.viewingSeat && s.viewingSeat !== seat)) return null;
  const sim = engine.buildSimSnapshot();
  const snapshot = sim ? { ...sim, actualBattle:null } : null;
  const stock = engine.getPlayerLoadouts(seat).map(({ chessId, charId, charType, bondList }) =>
    ({ chessId, charId, charType, bondList }));
  const visible = [...s.board, ...s.bench].map(u => ({ uid:u.id, name:u.n, code:u.c }));
  const { shop, term, gold, round, gameVersion, modeId, mapId } = s;
  return {
    schema:'wsyx.tactics/1', round, seat, gameVersion, modeId, mapId, term, gold,
    snapshot, visible, stock,
    shop: shop.map(({i,n,kind,p}) => ({i,n,kind,p})),
    offerOpen: !!s.options || (shop.length > 0 && shop.every(x=>x.p === 0)),
    options: s.options?.slice() || [],
    commandChoices: (s.commandChoices || []).map(x => x.name),
    inventory: s.beq.map(x => ({ id:x.id, name:x.full || x.n, advanced:x.gold })),
    teammates:s.players.filter(p=>p.seat!==seat).map(p=>({
      seat:p.seat, hp:p.hp,
      counts:Object.fromEntries(p.covenants.map(b=>[b.id,b.count]))
    })),
    activeBans: s.banPool?.source === 'battle' ? s.banPool.bonds.map(b =>
      ({ id:b.id, keep:b.survivors.map(u=>u.name) })) : null
  };
}
module.exports = { capture };
