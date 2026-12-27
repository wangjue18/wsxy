// Optional, opt-in adapter called by a source build of Arknights Live.
// No game integration or transport access. Exports only a self preparation snapshot.
const { mkdirSync, writeFileSync, renameSync } = require('node:fs');
const { join } = require('node:path');
const { homedir } = require('node:os');
const { capture } = require('./snapshot.cjs');
const dir=join(homedir(),'.wsxy');
const file=join(dir,'current.json');
let last=0, body, written=0, source, session=0, warned=false;
function publish(engine) {
  try {
    const now=Date.now();
    if (source !== engine) { source=engine; session=now; last=0; body=undefined; }
    if (now-last < 250) return;
    last=now;
    const entry=engine ? capture(engine) : null;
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
