import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {writeFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Session} from '../src/desktop/session.js';
import {timeline} from '../src/tactics/replay.js';
import {layout} from '../src/tactics/runtime.js';

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('live bursts start one search, shops only refresh intel, manual/cancel bypass the auto queue',
  {skip:!process.env.WSXY_TEST_LIVE,timeout:60000},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'live-scheduling-')),feedDir=join(dir,'.wsxy');await mkdir(feedDir);
  const rows=timeline(layout(process.env.WSXY_TEST_LIVE),resolve('upstreams/arknights-live/scripts/fixtures/records/fixture-v3_1_1-multi-full.jsonl'));
  const round=n=>structuredClone(rows.find(r=>!r.effect&&r.entry.round===n).entry);
  let entry=round(1);const events=[];
  const beat=()=>{const file=join(feedDir,'current.json');writeFileSync(file+'.tmp',JSON.stringify({schema:'wsxy.feed/1',at:Date.now(),session:1,entry}));renameSync(file+'.tmp',file);};
  beat();const heartbeat=setInterval(beat,100);
  const session=new Session(event=>events.push(event),{stateDirectory:feedDir});
  const waitFor=async predicate=>{
    const end=Date.now()+25000;
    while(Date.now()<end){const event=events.find(predicate);if(event)return event;await pause(20);}
    throw Error('Missing event: '+events.slice(-6).map(e=>e.type+':'+(e.message||'')).join(','));
  };
  const starts=from=>events.filter(e=>e.type==='progress'&&e.done===0&&e.revision>=from);
  try {
    await session.open(resolve(process.env.WSXY_TEST_LIVE),null,true);
    const first=await waitFor(e=>e.type==='partial');
    const originalStarts=starts(first.revision).length;
    entry.shop=[{i:0,n:'测试装备',kind:'item',p:2}];entry.gold--;
    entry.snapshot.funds--;entry.snapshot.shopLevel++;entry.snapshot.roundStats.refreshes++;
    beat();await waitFor(e=>e.type==='intel'&&e.ctx.shop[0]?.n==='测试装备');
    entry.snapshot.board.reverse();entry.snapshot.bench.reverse();entry.snapshot.bonds.reverse();entry.visible.reverse();beat();
    await pause(1500);
    assert.equal(starts(first.revision).length,originalStarts,'shop bookkeeping and array order must not rerun placement');
    assert.equal(events.filter(e=>e.type==='view').length,1);
    session.command('cancel',{revision:first.revision});
    entry=round(2);beat();
    const second=await waitFor(e=>e.type==='view'&&e.round===2);
    for(let i=0;i<5;i++){
      entry.snapshot.board[0].dir=(entry.snapshot.board[0].dir+1)%4;entry.snapshot.funds--;beat();await pause(400);
    }
    assert.equal(starts(second.revision).length,0,'rapid round-start updates must settle before starting');
    const settled=await waitFor(e=>e.type==='partial'&&e.revision>=second.revision);
    assert.equal(starts(second.revision).length,1);
    session.command('run',{revision:settled.revision,profile:'quick'});
    await waitFor(e=>e.type==='progress'&&e.done===0&&e.revision===settled.revision&&starts(second.revision).length===2);
    session.command('cancel',{revision:settled.revision});
    entry=round(3);beat();
    const third=await waitFor(e=>e.type==='view'&&e.round===3);
    session.command('cancel',{revision:third.revision});
    await waitFor(e=>e.type==='stopped'&&e.revision===third.revision);
    await pause(1500);assert.equal(starts(third.revision).length,0,'cancel must remove a pending automatic search');
    entry=round(4);beat();const fourth=await waitFor(e=>e.type==='view'&&e.round===4);
    entry=null;beat();await waitFor(e=>e.type==='waiting'&&e.revision>fourth.revision);
    await pause(1200);assert.equal(starts(fourth.revision).length,0,'leaving preparation must cancel the pending search');
  } finally {clearInterval(heartbeat);session.close();await rm(dir,{recursive:true,force:true});}
});
