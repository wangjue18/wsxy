import { statSync, readFileSync } from 'node:fs';

export function checkEntry(e) {
  const list=(v,limit)=>Array.isArray(v) && v.length<=limit;
  if (!e || e.schema!=='wsyx.tactics/1' || !Number.isInteger(e.round) || e.round<1 || e.round>100 ||
      ![1,2,3,4].includes(e.seat) || !['V3_1','V3_1_1'].includes(e.gameVersion) ||
      !list(e.visible,80) || !list(e.stock,512) || !list(e.shop,24) || !list(e.inventory,80) ||
      !list(e.teammates,3) || !list(e.options,20) || !list(e.commandChoices,20)) throw Error('局面格式或数据版本不受支持');
  const label=v=>typeof v==='string' && v.length<=160;
  if (e.visible.some(u=>!u || (u.gear!==undefined && (!list(u.gear,24) || !u.gear.every(label))) ||
      (u.onBoard!==undefined && typeof u.onBoard!=='boolean'))) throw Error('干员装备或位置格式错误');
  if (e.waves!==undefined && (!list(e.waves,15) || new Set(e.waves.map(w=>w?.round)).size!==e.waves.length ||
      e.waves.some(w=>!w || !Number.isInteger(w.round) || w.round<1 || w.round>15 ||
        ![w.type,w.label,w.boss].every(label) || !list(w.actions,160) || !list(w.enemies,160) ||
        w.enemies.some(x=>!label(x?.name) || !Number.isSafeInteger(x.count) || x.count<1) ||
        w.actions.some(a=>!label(a?.id) || !Number.isSafeInteger(a.index) || !Number.isSafeInteger(a.count)))))
    throw Error('波次计划格式错误');
  if (e.support!==undefined && (!list(e.support,13) || e.support.some(a=>!a ||
      !Number.isInteger(a.round) || a.round<1 || a.round>=e.round || !list(a.players,1) ||
      a.players.some(p=>p?.seat!==e.seat || ![p.leaks,p.caught,p.finalLeaks,p.timeoutLeaks]
        .every(n=>Number.isSafeInteger(n) && n>=0))))) throw Error('协防历史格式错误');
  const s=e.snapshot;
  const teammate=e.viewingTeammate===true;
  if (s && (s.gameVersion!==e.gameVersion || s.seat!==e.seat || (teammate ? s.isSelf!==false : !s.isSelf) || s.phase!=='prep' ||
      s.round!==e.round || s.currentRound!==e.round || s.isFutureWave || s.actualBattle ||
      !list(s.board,36) || !list(s.bench,48) || !list(s.summons,36) || !list(s.waveActions,160) ||
      !list(s.bonds,100) || !list(s.cmdUses,128))) throw Error('快照与当前本席休整期不一致');
  return e;
}

export function readFeed(file, now=Date.now()) {
  const info=statSync(file);
  if (!info.isFile() || info.size>2*1024*1024) throw Error('实时文件无效或超过 2 MiB');
  const data=JSON.parse(readFileSync(file,'utf8'));
  if (data.schema!=='wsyx.feed/1' || !Number.isSafeInteger(data.session) ||
      !Number.isSafeInteger(data.at) || now-data.at>5000 || data.at>now+1000) throw Error('实时数据已过期，等待 Live 更新');
  return {session:data.session,entry:data.entry===null ? null : checkEntry(data.entry)};
}
