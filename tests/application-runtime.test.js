import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {writeFileSync,renameSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Session} from '../src/desktop/session.js';
import {layout} from '../src/tactics/runtime.js';
import {timeline} from '../src/tactics/replay.js';
import {boardSignature} from '../src/tactics/overlay-live.js';

test('application freezes edits, release refreshes, a new round clears it and teammates only simulate',
 {skip:!process.env.WSYX_TEST_LIVE,timeout:45000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'apply-feed-'));
 const feedDir=join(dir,'.wsyx');await mkdir(feedDir);
 const file=resolve('upstreams/arknights-live/scripts/fixtures/records/fixture-v3_1_1-multi-full.jsonl');
 const rounds=timeline(layout(process.env.WSYX_TEST_LIVE),file);
 let entry=structuredClone(rounds.find(r=>!r.effect&&r.entry.round===1).entry);
 let mate=null;
 const write=(name,data)=>{const path=join(feedDir,name);writeFileSync(path+'.tmp',JSON.stringify(data));renameSync(path+'.tmp',path)};
 const beat=()=>{
  write('current.json',{schema:'wsyx.feed/1',at:Date.now(),session:1,entry});
  if(mate)write('overlay-teammate.json',{schema:'wsyx.overlay-teammate/1',at:Date.now(),snapshot:mate});
 };
 beat();const heartbeat=setInterval(beat,150),events=[];
 const session=new Session(event=>events.push(event),{stateDirectory:feedDir});
 async function waitFor(predicate){
  const end=Date.now()+25000;
  while(Date.now()<end){const value=events.find(predicate);if(value)return value;await new Promise(r=>setTimeout(r,20));}
  throw Error('No event matched. Recent events '+events.slice(-5).map(e=>e.type+':'+(e.message||'')).join(','));
 }
 try{
  await session.open(resolve(process.env.WSYX_TEST_LIVE),null,true);
  const partial=await waitFor(e=>e.type==='partial');
  assert.equal(partial.result.provisional,true);
  session.command('apply',{revision:partial.revision-1,plan:'guard',requestId:10});
  await waitFor(e=>e.type==='applyRejected'&&e.requestId===10);
  const selected=partial.result.guard.board;
  session.command('apply',{revision:partial.revision,plan:'guard',layoutSignature:boardSignature(selected),requestId:11});
  const applied=await waitFor(e=>e.type==='applied'&&e.requestId===11);
  assert.deepEqual(applied.score.board,selected,'apply must pin the clicked candidate, not a newer winner with the same label');
  const views=events.filter(e=>e.type==='view').length;
  entry.snapshot.board[0].dir=(entry.snapshot.board[0].dir+1)%4;beat();
  await new Promise(r=>setTimeout(r,800));
  assert.equal(events.filter(e=>e.type==='view').length,views);
  session.command('release',{revision:applied.revision,requestId:12});
  await waitFor(e=>e.type==='released'&&e.requestId===12);
  const refreshed=await waitFor(e=>e.type==='view'&&e.revision>applied.revision);
  assert.equal(refreshed.board.find(u=>u.uid===entry.snapshot.board[0].uid).dir,entry.snapshot.board[0].dir);
  const another=await waitFor(e=>e.type==='partial'&&e.revision===refreshed.revision);
  session.command('apply',{revision:another.revision,plan:'guard',requestId:13,
    layoutSignature:boardSignature(another.result.guard.board)});
  await waitFor(e=>e.type==='applied'&&e.requestId===13);
  entry=structuredClone(rounds.find(r=>!r.effect&&r.entry.round===2).entry);beat();
  const nextRound=await waitFor(e=>e.type==='view'&&e.round===2&&e.revision>another.revision);
  session.command('apply',{revision:another.revision,plan:'guard',requestId:14});
  await waitFor(e=>e.type==='applyRejected'&&e.requestId===14);
  session.command('cancel',{revision:nextRound.revision});
  mate={...structuredClone(entry.snapshot),isSelf:false,seat:entry.seat===1?2:1};
  beat();
  const simulation=await waitFor(e=>e.type==='result'&&e.result.simulationOnly);
  assert.equal(simulation.result.evaluated,1);
  assert.equal(simulation.result.scores.length,1);
  assert.equal(simulation.result.seeds,12);
  assert.equal(events.some(e=>e.type==='partial'&&e.revision===simulation.revision),false);
 }finally{
  clearInterval(heartbeat);session.close();
  await rm(dir,{recursive:true,force:true});
 }
});
