// Optional, opt-in adapter called by a source build of Arknights Live.
// No game integration or transport access. Exports only a self preparation snapshot.
const { mkdirSync, writeFileSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { homedir } = require('node:os');
const { capture } = require('./snapshot.cjs');
const { saveCheckpoint, loadCheckpoint, matchesCheckpoint, restoreOpening } = require('./opening-checkpoint.cjs');
const dir=join(homedir(),'.wsxy');
const file=join(dir,'current.json');
const checkpointFile=join(dir,'opening-checkpoint.json');
const CHECKPOINT_INTERVAL_MS=30000;
let last=0, body, written=0, source, session=0, warned=false;
let checkpointWritten=0, restoredFor=null;
function hydrate(engine) {
  const s=engine?.current;
  // Only a fresh, incomplete engine needs this. A normally started match has
  // mapId/modeId from s2c:300 and overwrites the checkpoint at the next prep.
  if (!s || s.phase==='idle' || !s.round || s.round<1 || (s.mapId && s.modeId) ||
      restoredFor===engine) return;
  const now=Date.now();
  const checkpoint=loadCheckpoint(checkpointFile);
  if (!checkpoint || !matchesCheckpoint(engine,checkpoint,now)) return;
  if (restoreOpening(engine,checkpoint)) restoredFor=engine;
}
function publish(engine) {
  try {
    const now=Date.now();
    if (source !== engine) { source=engine; session=now; last=0; body=undefined; checkpointWritten=0; }
    hydrate(engine);
    if (now-last < 250) return;
    last=now;
    const entry=engine ? capture(engine) : null;
    // s2c:300 is not repeated on every round. Keep the opening context locally
    // so a later Live/worker restart can rebuild the same match's snapshot.
    if (engine && entry?.snapshot && now-checkpointWritten>=CHECKPOINT_INTERVAL_MS) {
      try { if (saveCheckpoint(checkpointFile,engine,now)) checkpointWritten=now; }
      catch { /* a checkpoint failure must not interrupt the live overlay export */ }
    }
    const content=JSON.stringify(entry);
    if (content===body && now-written<1000) return;
    if (!written) mkdirSync(dir,{recursive:true,mode:0o700});
    const temp=file+'.'+process.pid+'.tmp';
    writeFileSync(temp,JSON.stringify({schema:'wsxy.feed/1',at:now,session,entry}),{mode:0o600});
    renameSync(temp,file);
    body=content; written=now;
  } catch (err) {
    if (!warned) console.warn('WSXY 导出失败',err.message);
    warned=true;
  }
}
module.exports={publish};
