import test from 'node:test';
import assert from 'node:assert/strict';
import {liveInputKey,liveInfoKey,latestSnapshot} from '../src/tactics/live-input.js';
import {nextOverlay} from '../src/tactics/overlay-live.js';

const entry=()=>({round:2,seat:1,gameVersion:'V3_1_1',mapId:'map',modeId:'mode',support:[],shop:[],gold:20,
  snapshot:{board:[{uid:1,x:1,y:2,dir:0,items:['A']},{uid:2,x:2,y:3,dir:1,items:[]}],
    bench:[{uid:3,slot:0},{uid:4,slot:1}],bonds:[{id:'A',layers:1},{id:'B',layers:2}],
    summons:[{ownerUid:1,x:0,y:0},{ownerUid:2,x:0,y:1}],cmdUses:[{id:'A'},{id:'B'}],
    funds:20,shopLevel:2,looseItems:1,roundStats:{refreshes:1},waveActions:[{id:'E',count:2,index:0}]}});

test('shop contents, economy and round bookkeeping update intel without invalidating placement',()=>{
  const before=entry(),after=structuredClone(before);
  after.shop=[{i:0,n:'装备',kind:'item'}];after.gold=10;
  Object.assign(after.snapshot,{funds:10,shopLevel:3,looseItems:2,roundStats:{refreshes:5,buys:1,spent:10}});
  assert.equal(liveInputKey(1,before),liveInputKey(1,after));
  assert.notEqual(liveInfoKey(before),liveInfoKey(after));
  assert.notEqual(liveInputKey(1,after),liveInputKey(2,after),'a new match must still recalculate');
});

test('entity/table ordering is ignored while physical changes and operation order stay significant',()=>{
  const before=entry(),after=structuredClone(before);
  for(const field of ['board','bench','bonds','summons'])after.snapshot[field].reverse();
  assert.equal(liveInputKey(1,before),liveInputKey(1,after));
  for(const change of [e=>e.snapshot.board[0].dir++,e=>e.snapshot.board[0].items.push('B'),
    e=>e.snapshot.bonds[0].layers++,e=>e.snapshot.bench[0].slot++,e=>e.snapshot.cmdUses.reverse(),
    e=>e.snapshot.waveActions[0].count++,e=>e.round++,e=>e.seat=2]){
    const changed=entry();change(changed);assert.notEqual(liveInputKey(1,before),liveInputKey(1,changed));
  }
});

test('manual runs receive fresh shop inputs without changing the current revision entity order',()=>{
  const before=entry().snapshot,after=structuredClone(before);
  after.board.reverse();after.bench.reverse();after.funds=5;after.roundStats.refreshes=9;
  const actual=latestSnapshot(before,after);
  assert.deepEqual(actual.board.map(u=>u.uid),[1,2]);assert.equal(actual.funds,5);
  assert.equal(actual.roundStats.refreshes,9);assert.equal(before.funds,20);
  assert.deepEqual(after.board.map(u=>u.uid),[2,1]);
  after.board[0].uid=99;
  assert.equal(latestSnapshot(before,after).board[0].uid,99,'an applied manual swap must not lose its new operator');
});

test('intel refresh keeps provisional, running and applied references intact',()=>{
  const previous={schema:'wsxy.overlay-tactics/1',follow:true,revision:5,status:'running',
    appliedPlan:'guard',result:{provisional:true},progress:{done:8,limit:32}};
  const next=nextOverlay(previous,{type:'intel',revision:5,waves:[],ctx:{shop:[{i:0,n:'装备',kind:'item'}]}});
  assert.equal(next.result,previous.result);assert.equal(next.progress,previous.progress);
  assert.equal(next.status,'running');assert.equal(next.appliedPlan,'guard');
  assert.equal(next.intel.shop[0].n,'装备');
  assert.equal(nextOverlay(next,{type:'intel',revision:4,waves:[]}),null);
});
