export const LIVE_SETTLE_MS=900;

const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
const rows=value=>Array.isArray(value)?value.map(canonical).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))):value;

function snapshotInput(snapshot,automatic=false) {
  if(!snapshot)return snapshot;
  const out={...snapshot};
  // Shop/economy updates refresh tracking only. A manual run still receives
  // the complete, latest snapshot, including all round-layer bookkeeping.
  if(automatic)for(const key of ['funds','shopLevel','looseItems','roundStats'])delete out[key];
  // These collections identify entities, rather than an operation sequence.
  // Keep command uses, equipment order and spawn actions in their original order.
  for(const key of ['board','bench','summons','bonds','teammateBands','teammateDeckCarriers'])out[key]=rows(snapshot[key]);
  return out;
}

export function liveInputKey(session,entry) {
  return JSON.stringify(canonical({session,round:entry.round,seat:entry.seat,
    version:entry.gameVersion,map:entry.mapId,mode:entry.modeId,
    snapshot:snapshotInput(entry.snapshot,true),support:rows(entry.support)}));
}

export function latestSnapshot(previous,next) {
  if(!previous||!next)return next;
  const out={...next};
  for(const key of ['board','bench']) {
    const byUid=new Map(next[key].map(unit=>[unit.uid,unit]));
    if(previous[key].length===byUid.size&&previous[key].every(unit=>byUid.has(unit.uid)))
      out[key]=previous[key].map(unit=>byUid.get(unit.uid));
  }
  return out;
}

export function liveInfoKey(entry) {
  return JSON.stringify(canonical({...entry,snapshot:snapshotInput(entry.snapshot)}));
}
