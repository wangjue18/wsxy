import test from 'node:test';
import assert from 'node:assert/strict';
import { recommend,scoreRuns,profiles,DEFAULT_PROFILE } from '../src/tactics/placement.js';
import { explainLeaks } from '../src/tactics/runtime.js';

const a={uid:1,name:'甲',x:2,y:2,dir:0};
const tile=y=>({x:2,y});
const legal=new Map([[1,[tile(2),tile(3),tile(4)]]]);
const equal=async (candidate,seeds)=>seeds.map(()=>({leaks:0,gains:{}}));
const opts={board:[a],legal,evaluate:equal,profile:'quick'};
test('the default recommendation profile is standard',async()=>{
  assert.equal(DEFAULT_PROFILE,'normal');
  const result=await recommend({board:[a],legal,evaluate:equal});
  assert.equal(result.seeds,profiles.normal.seeds);
  assert.equal(result.evaluated,12); // one operator only has 12 legal placements, below the standard cap of 32
});
test('two objectives rank the same samples and keep the baseline',async()=>{
  const flags=[],seen=new Set();
  const result=await recommend({...opts,progress:v=>flags.push(v),evaluate:async(board,seeds)=>{
    assert.deepEqual(seeds,Array.from({length:profiles.quick.seeds},(_,i)=>i+1));
    const key=JSON.stringify(board);
    assert.ok(!seen.has(key));seen.add(key);
    return seeds.map(()=>({leaks:board[0].y===3 ? 0:2,gains:{A:board[0].y,B:2}}));
  }});
  assert.equal(result.evaluated,profiles.quick.boards);
  assert.equal(flags.at(-1).done,result.evaluated);
  assert.equal(result.guard.leaks,0);assert.equal(result.guard.board[0].y,3);
  assert.equal(result.stack.layers,6);assert.equal(result.stack.board[0].y,4);
  assert.equal(result.baseline.board[0].y,2);
  assert.equal(result.same,false);
});
test('worst leak breaks ties, individual gains are averaged and unique combined optimum is labelled',async()=>{
  const score=scoreRuns([{leaks:0,gains:{A:3}},{leaks:2,gains:{B:5}}]);
  assert.deepEqual(score,{leaks:1,layers:4,worst:2,clear:0.5,byBond:{A:1.5,B:2.5}});
  const r=await recommend({...opts,evaluate:async([u],seeds)=>seeds.map((_,i)=>({
    leaks:u.y===3&&u.dir===0?1:i%2===0?0:2,gains:{B:u.y===3&&u.dir===0?3:2}
  }))});
  assert.equal(r.guard.worst,1);assert.equal(r.same,true);assert.ok(r.alternative);
  const tied=await recommend(opts);
  assert.notDeepEqual(tied.guard.board,tied.stack.board);
  assert.equal(tied.guard.changes,0);
});
test('locked units, summons and their owners stay in place',async()=>{
  const board=[a,{...a,uid:2,y:3},{...a,uid:3,y:4}];
  const moves=board.map(p=>[p.uid,[2,3,4,5,6].map(tile)]);
  await recommend({board,legal:new Map(moves),locked:[1],summons:[{ownerUid:2,...tile(5)}],
    evaluate:async (units,seeds)=>{
      assert.deepEqual(units.slice(0,2),board.slice(0,2));
      assert.ok([4,6].includes(units[2].y));
      return equal(units,seeds);
    }});
  assert.equal((await recommend({...opts,locked:[1]})).evaluated,1);
});
test('swaps require mutual tile legality, rotations preserve identity',async()=>{
  const board=[a,{...a,uid:2,y:3}];
  for (const canSwap of [false,true]) {
    const map=new Map([[1,[tile(2),tile(3)]],[2,canSwap?[tile(2),tile(3)]:[tile(3)]]]);
    let swapped=false;
    await recommend({board,legal:map,evaluate:async (units,seeds)=>{
      assert.deepEqual(units.map(x=>x.uid),[1,2]);
      assert.notEqual(units[0].y,units[1].y);
      if (units[0].y===3) swapped=true;
      return equal(units,seeds);
    }});
    assert.equal(swapped,canSwap);
  }
});
test('corrupt input, inconsistent samples and simulator failures stop the entire comparison',async()=>{
  for (const fields of [{board:[a,a]},{board:[{...a,dir:8}]},{board:[{...a,y:10}]},
    {summons:[{ownerUid:5,...tile(4)}]}, {profile:'huge'},{evaluate:async()=>[]},
    {evaluate:async()=>{throw Error('failed');}}]) await assert.rejects(recommend({...opts,...fields}));
  for (const run of [{},{leaks:-1,gains:{}},{leaks:1,gains:{a:NaN}}]) assert.throws(()=>scoreRuns([run]));
});
test('per-unit and per-stage layer attribution is averaged per sample and keeps the ranked totals',async()=>{
  const score=scoreRuns([
    {leaks:0,gains:{A:2},byUnit:{'1':{A:2}},byStage:{battle:{A:2}}},
    {leaks:1,gains:{A:4},byUnit:{'1':{A:3},'2':{A:1}},byStage:{battle:{A:1},prepEnd:{A:3}}},
  ]);
  assert.equal(score.layers,3);
  assert.deepEqual(score.byUnit,{'1':{A:2.5},'2':{A:0.5}});
  assert.deepEqual(score.byStage,{battle:{A:1.5},prepEnd:{A:1.5}});
  assert.throws(()=>scoreRuns([{leaks:0,gains:{A:1},byUnit:{'1':{A:-1}}}]),/叠层归因数据异常/);
  assert.throws(()=>scoreRuns([{leaks:0,gains:{A:1},byStage:{battle:'bad'}}]),/叠层归因数据异常/);
});
test('leak attribution averages enemy types and distinguishes timeout from air leaks',()=>{
  const timeout=scoreRuns([
    {leaks:1,gains:{},leakedEnemies:{enemy_a:1},timeout:true},
    {leaks:3,gains:{},leakedEnemies:{enemy_a:2,enemy_b:1},timeout:false},
  ]);
  assert.deepEqual(timeout.leakedEnemies,{enemy_a:1.5,enemy_b:0.5});
  assert.equal(timeout.timeoutRate,0.5);
  const raw={enemies:{enemy_a:{name:'甲',isFlyEnemy:false},enemy_b:{name:'乙',isFlyEnemy:true}}};
  const timedOut=explainLeaks(timeout,raw);
  assert.equal(timedOut.kind,'timeout');
  assert.match(timedOut.summary,/均剩 2 只/);
  assert.equal(timedOut.topLeaked[0].name,'甲');
  assert.match(timedOut.details.join(' '),/甲 均1\.5只/);
  const air=explainLeaks({leaks:2,leakedEnemies:{enemy_b:2},timeoutRate:0},raw);
  assert.equal(air.kind,'air');
  assert.match(air.summary,/对空火力不足/);
  assert.equal(explainLeaks({leaks:0},raw),null);
});
test('cancellation stops publication of in-flight samples',async()=>{
  const controller=new AbortController();
  let count=0;
  await assert.rejects(recommend({...opts,signal:controller.signal,progress:()=>count++,
    evaluate:async(...args)=>{controller.abort();return equal(...args);}
  }),{name:'AbortError'});
  assert.equal(count,0);
});
