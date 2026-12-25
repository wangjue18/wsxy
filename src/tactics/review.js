// Reuse the observed number saved in each earlier encounter as a scenario, not a guaranteed capacity.
export function supportHistory(rounds,seat,round) {
  const samples=[];
  for (const a of rounds||[]) {
    if (a.round>=round || a.status!=='settled' || !a.hasSettlement) continue;
    const p=a.players.find(x=>x.seat===seat);
    if (p?.leaks>0 && p.caught+p.finalLeaks+p.timeoutLeaks===p.leaks)
      samples.push({round:a.round,leaks:p.leaks,caught:p.caught});
  }
  return samples;
}

export function afterSupport(samples,leaks) {
  if (!samples?.length || !leaks?.length) return null;
  let remaining=0;
  for (const n of leaks) for (const {caught} of samples) remaining+=Math.max(0,n-caught);
  return remaining/(samples.length*leaks.length);
}

// Called only after the replay has finished. Keep observations outside tactical snapshots.
export function settlement(state,round,seat) {
  const a=state.assistances?.find(x=>x.round===round);
  const p=a?.players.find(x=>x.seat===seat);
  if (p) return {kind:'assist',status:a.status,total:a.total,caught:a.caught,
    leaks:p.leaks,saved:p.caught,final:p.finalLeaks,timeout:p.timeoutLeaks,
    defenders:a.defenders.map(d=>({seat:d.seat,caught:d.caught}))};
  const boss=state.damage?.find(x=>x.round===round);
  if (boss && round>=14) return {kind:'boss',hp:boss.bossMaxHp,defeated:boss.defeated,
    partial:boss.partial,players:boss.players.filter(p=>Number.isFinite(p.damage))
      .map(({seat,damage,source})=>({seat,damage,source}))};
  return null;
}
