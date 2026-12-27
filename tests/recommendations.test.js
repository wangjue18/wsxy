import test from 'node:test';
import assert from 'node:assert/strict';
import {meetsRiskCap,rankLayouts,verifyLayouts,targetGain,profiles,recommend} from '../src/tactics/placement.js';
import {Session} from '../src/desktop/session.js';

const score=(y,leaks,A,B,changes=1)=>({
  board:[{uid:1,x:2,y,dir:1,name:'甲'}],leaks,layers:A+B,byBond:{A,B},worst:leaks+1,changes
});
const base=score(2,3,1,1,0),safe=score(3,0,2,2),max=score(4,5,0,15),focus=score(5,2,5,0);
const scores=[base,safe,max,focus];

test('every profile uses at least ten simulations per layout and retest keeps the same floor',async()=>{
  for (const [name,profile] of Object.entries(profiles)) {
    assert.ok(profile.seeds>=10,`${name} should use at least 10 simulations per layout`);
  }
  assert.ok(profiles.quick.seeds<profiles.normal.seeds && profiles.normal.seeds<profiles.deep.seeds);
  const report=await verifyLayouts([safe],{},async (_board,seeds)=>seeds.map(()=>({leaks:0,gains:{}})));
  assert.ok(report.seeds>=10);
});

test('selected effective bonds replace total layers as the live stack objective',async()=>{
  const board=[{uid:1,x:2,y:2,dir:0}];
  const tile=y=>({x:2,y});
  const options={profile:'quick',board,legal:new Map([[1,[tile(2),tile(3)]]]),
    evaluate:async([unit],seeds)=>seeds.map(()=>({leaks:0,
      gains:unit.y===3?{A:2,B:30}:{A:20,B:2}}))};
  const all=await recommend(options);
  assert.equal(all.stack.board[0].y,3);
  assert.deepEqual(all.targetBonds,[]);
  const focused=await recommend({...options,targetBonds:['A']});
  assert.deepEqual(focused.targetBonds,['A']);
  assert.equal(focused.stack.board[0].y,2);
  assert.equal(focused.guard.board[0].y,3);
  assert.equal(targetGain(focused.stack,['A']),20);
  assert.equal(targetGain(focused.stack,['A','B']),22);
  const stale=await recommend({...options,targetBonds:['A','missingBond']});
  assert.deepEqual(stale.targetBonds,['A']);
  const unavailable=await recommend({...options,targetBonds:['missingBond']});
  assert.deepEqual(unavailable.targetBonds,[]);
  assert.equal(unavailable.stack.board[0].y,3);
});

test('effective target ignores unused bonds when breaking stack ranking ties',()=>{
  const safe=score(3,0,1,0,1);
  const highUnused={...score(4,1,10,30,1),worst:2};
  const fewestEdits={...score(5,1,10,0,0),worst:2};
  assert.equal(rankLayouts([highUnused,safe,fewestEdits]).stack,highUnused);
  const targeted=rankLayouts([highUnused,safe,fewestEdits],{bonds:['A']});
  assert.equal(targeted.guard,safe);
  assert.equal(targeted.stack,fewestEdits);
  assert.equal(targeted.stack.byBond.B,0);
});

test('bond and average leak filters re-rank existing candidates without changing the guard result',()=>{
  const all=rankLayouts(scores);
  assert.equal(all.guard,safe);assert.equal(all.stack,max);
  const selected=rankLayouts(scores,{bond:'A',cap:'baseline'});
  assert.equal(selected.stack,focus);assert.equal(selected.eligible,3);
  const strict=rankLayouts(scores,{bond:'A',cap:'guard'});
  assert.equal(strict.guard,safe);assert.equal(strict.stack,safe);
  assert.equal(strict.same,true);assert.equal(strict.alternative,null);
  assert.equal(targetGain({byBond:{}},'A'),0);
  assert.deepEqual(scores,[base,safe,max,focus]);
  assert.throws(()=>rankLayouts(scores,{bond:'unavailable'}));
  assert.throws(()=>rankLayouts(scores,{cap:'invalid'}));
});
test('verification holds out all seeds and never feeds changed outcomes back into ranking',async()=>{
  const calls=[],progress=[];
  const report=await verifyLayouts(scores,{},async ([unit],seeds)=>{
    calls.push([unit.y,seeds]);return seeds.map(()=>({leaks:unit.y===2?0:10,gains:{A:4}}));
  },undefined,v=>progress.push(v));
  assert.equal(calls.length,4);assert.equal(report.seeds,20);
  assert.deepEqual(calls.map(c=>c[0]),[2,3,4,5]);
  assert.ok(calls.every(c=>c[1]===calls[0][1]));
  assert.ok(calls[0][1].every(n=>n>Math.max(...Object.values(profiles).map(p=>p.seeds))));
  assert.equal(progress.at(-1).done,4);
  assert.equal(report.results.guard.leaks,10);
  assert.equal(safe.leaks,0);assert.equal(rankLayouts(scores).guard,safe);
});
test('same-layout results reuse seeds once and preserve the displayed alternative',async()=>{
  let calls=0;
  const evaluate=async (board,seeds)=>{calls++;return seeds.map(()=>({leaks:1,gains:{}}));};
  const unique=await verifyLayouts([safe],{},evaluate);
  assert.equal(calls,1);
  assert.deepEqual(unique.results.baseline,unique.results.guard);
  const alt=await verifyLayouts([safe,base],{},evaluate);
  assert.equal(alt.total,2);assert.ok(alt.results.alternative);
  assert.equal(alt.results.stack,undefined);
});
test('cancelled or incomplete verification yields no partial results',async()=>{
  const c=new AbortController();
  await assert.rejects(verifyLayouts(scores,{},async()=>[]),/复测样本不足/);
  await assert.rejects(verifyLayouts(scores,{},async()=>{c.abort();return [];},c.signal),{name:'AbortError'});
});
test('worker accepts bounded re-ranking parameters only and owns all simulated boards',()=>{
  const session=new Session(()=>{}),sent=[];
  session.child={connected:true,send:m=>sent.push(m)};
  assert.throws(()=>session.command('run',{profile:'quick',allowBench:'yes'}));
  assert.throws(()=>session.command('verify',{bond:'x'.repeat(121),cap:'guard'}));
  assert.throws(()=>session.command('verify',{bond:'A',cap:'unknown'}));
  session.command('verify',{bond:'A',cap:'guard',revision:3,board:['forged']});
  assert.equal(sent[0].bond,'A');assert.equal(sent[0].cap,'guard');
  assert.ok(!Object.hasOwn(sent[0],'board'));
  session.command('run',{profile:'quick',allowBench:false,bench:[{uid:99}]});
  assert.equal(sent[1].allowBench,false);
  assert.ok(!Object.hasOwn(sent[1],'bench'));
  assert.ok(!Object.hasOwn(sent[1],'bonds'));
  assert.throws(()=>session.command('run',{profile:'quick',bonds:'A'}));
  assert.throws(()=>session.command('run',{profile:'quick',bonds:['x'.repeat(81)]}));
  session.command('run',{profile:'quick',bonds:['A','B']});
  assert.deepEqual(sent[2].bonds,['A','B']);
});

test('limit worst leaks alone or alongside mean and recheck on fresh runs',async()=>{
  const spike={...score(6,1,20,0),worst:6};
  const steady={...score(7,4,10,0),worst:4};
  const pool=[base,spike,steady,focus];
  assert.equal(rankLayouts(pool,{cap:'baseline'}).stack,spike);
  const worst=rankLayouts(pool,{cap:'worst'});
  assert.equal(worst.guard,spike);
  assert.equal(worst.stack,steady);
  const both=rankLayouts(pool,{cap:'both',bond:'A'});
  assert.equal(both.stack,focus);
  assert.equal(both.eligible,2);
  const {results}=await verifyLayouts(pool,{cap:'both',bond:'A'},async ([unit],seeds)=>
    seeds.map((_,i)=>({leaks:unit.y===5 ? (i===0?5:0) : 2,gains:{}})));
  assert.ok(results.stack.leaks<results.baseline.leaks);
  assert.equal(meetsRiskCap(results.stack,results.baseline,results.guard,'both'),false);
  assert.equal(meetsRiskCap(results.stack,results.baseline,results.guard,'worst'),false);
});

test('balanced layout minimizes relative tradeoff, follows caps and is independently checked',async()=>{
  const mid=score(8,2,7,0);
  const pool=[base,safe,max,mid];
  assert.equal(rankLayouts(pool).balance,mid);
  assert.equal(rankLayouts(pool,{cap:'guard'}).balance,safe);
  const report=await verifyLayouts(pool,{},async ([unit],seeds)=>seeds.map(()=>({leaks:unit.y,gains:{}})));
  assert.equal(report.results.balance.leaks,8);
  assert.equal(report.total,4);
});
