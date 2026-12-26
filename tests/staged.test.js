import test from 'node:test';
import assert from 'node:assert/strict';
import {recommend,verifyLayouts} from '../src/tactics/placement.js';
import {shortlistStages} from '../src/tactics/staged.js';
const board=[{uid:1,x:2,y:2,dir:0}];
const legal=new Map([[1,Array.from({length:9},(_,i)=>({x:2+i%3,y:2+Math.floor(i/3)}))]]);
test('staged scoring reuses pilot seeds, ranks equal-size finals and publishes provisional recommendations',async()=>{
 const calls=new Map(),partials=[],progress=[];
 const evaluate=async(b,seeds)=>{
  const key=JSON.stringify(b),seen=calls.get(key)||[];
  assert.ok(seeds.every(s=>!seen.includes(s)),'pilot samples must not run twice');
  calls.set(key,[...seen,...seeds]);
  return seeds.map(seed=>({leaks:seed%2,gains:{A:seed+b[0].y}}));
 };
 const result=await recommend({board,legal,profile:'normal',staged:true,evaluate,
  onPartial:r=>partials.push(r),progress:p=>progress.push(p)});
 assert.ok(partials.length>0);assert.ok(partials.every(r=>r.provisional&&r.seeds===4));
 assert.equal(result.seeds,12);assert.equal(result.provisional,false);
 assert.ok(result.finalists>=8&&result.finalists<=16);
 assert.ok(result.simulations<result.evaluated*12);
 for(const s of result.scores){
  assert.deepEqual(calls.get(JSON.stringify(s.board)),Array.from({length:12},(_,i)=>i+1));
 }
 assert.equal(result.simulations,[...calls.values()].reduce((n,a)=>n+a.length,0));
 assert.ok(progress.some(p=>p.stage==='finalize'));
 const independent=[];
 await verifyLayouts(result.scores,{},async(b,seeds)=>{independent.push(...seeds);return seeds.map(()=>({leaks:0,gains:{}}));});
 assert.ok(independent.every(s=>s>=1001));assert.equal(new Set(independent).size,20);
});
test('uncertain boundary candidates survive beyond the basic shortlist',()=>{
 const scores=Array.from({length:12},(_,i)=>({leaks:i,layers:20-i,byBond:{A:20-i},worst:i,changes:i}));
 const runs=new Map(scores.map((s,i)=>[s,Array.from({length:4},(_,j)=>({leaks:i===11?(j%2?22:0):i,gains:{A:20-i}}))]));
 const kept=shortlistStages(scores,runs,{gain:s=>s.layers,guardOrder:(a,b)=>a.leaks-b.leaks,minimum:3,maximum:6});
 assert.ok(kept.includes(scores[0]));
 assert.ok(kept.includes(scores[11]),'overlapping pilot uncertainty retains the borderline candidate');
 assert.ok(kept.length<=6);
});
test('cancelling pilot scoring prevents provisional and final publication',async()=>{
 const abort=new AbortController();let published=0;
 await assert.rejects(recommend({board,legal,profile:'normal',staged:true,signal:abort.signal,
  onPartial:()=>published++,evaluate:async(b,seeds)=>{abort.abort();return seeds.map(()=>({leaks:0,gains:{}}));}}),/abort/i);
 assert.equal(published,0);
});
