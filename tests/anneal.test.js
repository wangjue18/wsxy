import test from 'node:test';
import assert from 'node:assert/strict';
import {recommend,verifyLayouts,rankLayouts,profiles} from '../src/tactics/placement.js';

const row = y=>({x:2,y});
const board = Array.from({length:5},(_,i)=>({uid:i+1,...row(i+2),dir:0}));
const legal = new Map(board.map(u=>[u.uid,Array.from({length:8},(_,i)=>row(i+2))]));
const empty = async (_,seeds)=>seeds.map(()=>({leaks:0,gains:{}}));

test('annealing crosses a score valley, proposes all three objectives and never ranks on its proxy',async()=>{
  const fixedTiles = new Map(board.map(u=>[u.uid,[row(u.y)]]));
  const options = {
    board,legal:fixedTiles,profile:'quick',
    tacticalScore(units) {
      // A single turn always loses points. Only coordinated turns can improve.
      const count = dir=>units.filter(u=>u.dir===dir).length;
      const benefit = dir=>Math.max(0,count(dir)-1);
      const shared = count(0)===5 ? 2 : 3*benefit(3);
      return {combat:shared+4*benefit(1),stack:shared+4*benefit(2)};
    },
    evaluate:async(units,seeds)=>{
      assert.deepEqual(seeds,Array.from({length:profiles.quick.seeds},(_,i)=>i+1));
      const aligned = units.every(u=>u.dir===units[0].dir);
      // Deliberately reverse the simulated winners.
      const [leaks,layers] = aligned ? [[5,0],[10,10],[0,0],[4,6]][units[0].dir] : [6,1];
      return seeds.map(()=>({leaks,gains:{A:layers}}));
    }
  };
  const result=await recommend(options);
  assert.deepEqual(result,await recommend(options));
  assert.equal(result.search.iterations,1800);
  assert.equal(result.search.submitted,3);
  assert.ok(result.search.scored>result.evaluated);
  assert.equal(result.evaluated,12);
  assert.equal(result.baseline.board,board);
  assert.ok(result.guard.board.every(u=>u.dir===2));
  assert.ok(result.stack.board.every(u=>u.dir===1));
  assert.ok(result.balance.board.every(u=>u.dir===3));
  assert.equal(result.scores[0].changes,0);
  assert.equal(rankLayouts(result.scores,{cap:'both',bond:'A'}).stack,result.balance);
  const report=await verifyLayouts(result.scores,{},async(units,seeds)=>{
    assert.deepEqual(seeds,Array.from({length:20},(_,i)=>1001+i));
    return seeds.map(()=>({leaks:42,gains:{}}));
  });
  assert.equal(report.total,4);
  assert.equal(report.results.guard.leaks,42);
  assert.equal(result.guard.leaks,0);
});

test('all scored proposals respect identity, locked owners, reserved cells and bilateral legality',async()=>{
  const mixed = new Map(legal);
  mixed.set(3,[4,5,8].map(row));
  mixed.set(4,[5,6,9].map(row));
  const original = structuredClone(board);
  const options = {board,legal:mixed,locked:[1],summons:[{...row(7),ownerUid:2}]};
  let swap = false;
  const check = units=>{
    assert.deepEqual(units.slice(0,2),original.slice(0,2));
    assert.equal(new Set(units.map(u=>u.y)).size,board.length);
    for (const [i,u] of units.entries()) {
      assert.equal(u.uid,i+1);
      assert.ok(u.dir>=0 && u.dir<4 && u.y!==7);
      assert.ok(mixed.get(u.uid).some(p=>p.x===u.x && p.y===u.y));
    }
    if (units[3].y===6 && units[4].y===5) swap=true;
  };
  for (const [profile,{boards,seeds}] of Object.entries(profiles)) {
    const seen=new Set();
    const r=await recommend({...options,profile,tacticalScore:units=>{
      check(units);
      return {combat:units[2].y,stack:units[3].dir};
    },evaluate:async(units,s)=>{
      check(units);
      assert.equal(s.length,seeds);
      const key=JSON.stringify(units);
      assert.ok(!seen.has(key));
      seen.add(key);
      return empty(units,s);
    }});
    assert.equal(seen.size,boards);
    assert.equal(r.evaluated,boards);
    assert.ok(r.search.submitted>0);
  }
  assert.ok(swap);
  assert.deepEqual(board,original);
  const all=await recommend({...options,locked:board.map(u=>u.uid),evaluate:empty,
    tacticalScore:()=>assert.fail('all locked')});
  assert.equal(all.evaluated,1);
  assert.equal(all.search.iterations,0);
});

test('flat tactical scores return the quick budget to local search',async()=>{
  const opts={board,legal,evaluate:empty,profile:'quick'};
  const local=await recommend(opts);
  const mixed=await recommend({...opts,tacticalScore:()=>({combat:1,stack:0})});
  assert.equal(mixed.search.submitted,0);
  assert.deepEqual(mixed.scores,local.scores);
});

test('effective-bond targets add a targeted annealing chain without replacing broad exploration',async()=>{
  const one=[{uid:1,x:2,y:2,dir:0}];
  const move=[2,3,4].map(y=>({x:2,y}));
  const sampled=[];
  const result=await recommend({profile:'quick',board:one,legal:new Map([[1,move]]),
    tacticalScore(units) {
      const y=units[0].y;
      return {combat:0,stack:y===4?20:0,targetStack:y===3?20:0};
    },
    evaluate:async(units,seeds)=>{
      sampled.push(units[0].y);
      return seeds.map(()=>({leaks:0,gains:{A:units[0].y===3?20:units[0].y===4?5:0}}));
    }});
  assert.equal(result.search.iterations,2400,'three broad chains plus one target-aware chain');
  assert.ok(sampled.slice(1,3).includes(3),'target-aware leader must enter the first simulated batch');
  assert.ok(sampled.slice(1,3).includes(4),'broad-stack leader must remain available');
  assert.equal(result.stack.board[0].y,3);
});

test('IPC cancellation can interrupt the fast search before the next Live submission',async()=>{
  const controller=new AbortController();
  let evaluated=0, scored=0;
  await assert.rejects(recommend({board,legal,profile:'quick',signal:controller.signal,
    tacticalScore:()=>{
      if (++scored===1) setTimeout(()=>controller.abort(),0);
      return {combat:1,stack:0};
    },evaluate:(...args)=>{ evaluated++; return empty(...args); }
  }),{name:'AbortError'});
  assert.equal(evaluated,1);
  assert.ok(scored<1800);
});
