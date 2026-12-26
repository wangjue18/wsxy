import test from 'node:test';
import assert from 'node:assert/strict';
import {recommend,profiles,verifyLayouts} from '../src/tactics/placement.js';
import {placeRoster,validBench} from '../src/tactics/roster.js';
import {summarizePlacement} from '../src/tactics/overlay-live.js';

const tile = y=>({x:2,y});
const board = [1,2,3,4,5].map(uid=>({uid,name:'同名',...tile(uid+1),dir:1}));
const bench = [6,7,8,9].map((uid,i)=>({uid,name:'同名',slot:3*i}));
const legal = new Map([...board,...bench].map(u=>[u.uid,[2,3,4,5,6,7,8].map(tile)]));
const evaluate = async (team,seeds)=>seeds.map(()=>({leaks:0,gains:{}}));

test('a swapped UID carries its own equipment and loadout, and the outgoing UID takes exactly its slot',()=>{
  const snapshot = {
    board:board.map(u=>({...u,chessId:'a',items:['x'],loadout:{charId:'char_a'}})),
    bench:bench.map(u=>({...u,x:-1,y:-u.slot,dir:1,chessId:'b',items:['y'],loadout:{charId:'char_b'}})),
    bonds:[{id:'x',layers:123}]
  };
  const copy=structuredClone(snapshot);
  const next=board.slice();
  next[1]={...board[1],uid:9};
  next[3]={...board[3],uid:6,dir:2};
  const result=placeRoster(snapshot,next);
  assert.deepEqual(result.board.map(u=>u.uid),[1,9,3,6,5]);
  assert.deepEqual(result.bench.map(u=>u.uid),[4,7,8,2]);
  assert.deepEqual(result.board[1],{...board[1],uid:9,chessId:'b',items:['y'],loadout:{charId:'char_b'}});
  assert.deepEqual(result.bench[3],{...snapshot.board[1],slot:9,x:-1,y:-9});
  assert.equal(result.board[3].dir,2);
  assert.equal(placeRoster(snapshot,board).bench,snapshot.bench);
  assert.throws(()=>placeRoster(snapshot,next.slice(1)),/人数/);
  assert.throws(()=>placeRoster(snapshot,[next[1],...next.slice(1)]),/重复/);
  assert.throws(()=>placeRoster(snapshot,[{uid:99},...next.slice(1)]),/未知/);
  assert.deepEqual(snapshot,copy);
  const data={chess:{b:{}},items:{y:{itemType:'EQUIP'}}};
  assert.equal(validBench(snapshot,10,data),true);
  for (const change of [{uid:1},{uid:7},{slot:3},{slot:-1},{slot:10},{slot:null},{items:['unknown']},{chessId:'c'}]) {
    const altered=[{...snapshot.bench[0],...change},...snapshot.bench.slice(1)];
    assert.equal(validBench({...snapshot,bench:altered},10,data),false);
  }
});

test('one, two and three substitutions respect live limits, locks, terrain and summon owners',async()=>{
  const original = structuredClone({board,bench});
  const cells = new Map(legal);
  cells.set(6,[tile(4),tile(7),tile(8)]);
  const check = team=>{
    assert.equal(team.length,board.length);
    assert.deepEqual(team.slice(0,2),board.slice(0,2));
    assert.equal(new Set(team.map(u=>u.uid)).size,board.length);
    assert.equal(new Set(team.map(u=>u.y)).size,board.length);
    for (const u of team) {
      assert.notEqual(u.uid,9);
      assert.notEqual(u.y,7);
      assert.ok(cells.get(u.uid).some(p=>p.y===u.y));
      if (u.uid>5) assert.equal(u.fromSlot,bench.find(b=>b.uid===u.uid).slot);
    }
  };
  for (const [profile,depth] of [['quick',1],['normal',2],['deep',3]]) {
    const options={board,bench,profile,legal:cells,locked:[1,9],summons:[{ownerUid:2,...tile(7)}],
      tacticalScore:team=>({combat:team[2].dir,stack:team[3].dir}),
      scoreRoster:lineup=>team=>{
        check(team);
        assert.deepEqual(team.map(u=>u.uid),lineup.map(u=>u.uid));
        return {combat:team.find(u=>u.uid===6)?.dir || 0,stack:team.filter(u=>u.uid>5).length};
      },
      evaluate:async(team,seeds)=>{
        check(team);
        const count=team.filter(u=>u.uid>5).length;
        assert.equal(seeds.length,profiles[profile].seeds);
        return seeds.map(()=>({leaks:3-count,gains:{A:count}}));
      }};
    const r=await recommend(options);
    assert.equal(r.evaluated,profiles[profile].boards);
    assert.ok(r.benchEvaluated>0);
    assert.equal(r.baseline.board,board);
    assert.equal(r.guard.swaps,depth);
    assert.equal(r.guard.changes,depth);
    assert.equal(Math.max(...r.scores.map(s=>s.swaps)),depth);
    assert.deepEqual(await recommend(options),r);
  }
  assert.deepEqual({board,bench},original);
});

test('full bench needs a direct legal exchange, and in-place swaps remain distinct for independent verification',async()=>{
  const opts={board:[board[0]],bench:[bench[0]],profile:'quick',legal:new Map([[1,[tile(2)]],[6,[tile(3)]]]),
    evaluate:async([u],seeds)=>seeds.map(()=>({leaks:u.uid===6?0:1,gains:{}}))};
  const blocked=await recommend({...opts,full:true});
  assert.equal(blocked.benchEvaluated,0);
  const open=await recommend(opts);
  assert.equal(open.guard.board[0].y,3);
  const direct={...opts,full:true,legal:new Map([[1,[tile(2)]],[6,[tile(2)]]])};
  const r=await recommend(direct);
  assert.equal(r.guard.changes,1);
  assert.deepEqual(r.guard.board[0],{...board[0],uid:6,fromSlot:0});
  const calls=[];
  await verifyLayouts(r.scores,{},async(team,seeds)=>{
    calls.push(team[0].uid);
    assert.deepEqual(seeds,Array.from({length:20},(_,i)=>1001+i));
    return opts.evaluate(team,seeds);
  });
  assert.ok(calls.includes(1) && calls.includes(6));
  const summary=summarizePlacement(r,{}, {6:'incoming'});
  assert.equal(summary.benchEvaluated,r.benchEvaluated);
  assert.equal(summary.plans[0].board[0].fromSlot,0);
  assert.equal(summary.plans[0].board[0].charId,'incoming');
  assert.equal(summary.original.board[0].uid,1);
  const tied=await recommend({...direct,evaluate});
  assert.equal(tied.guard.swaps,0);
  assert.equal(tied.stack.swaps,0);
  assert.equal((await recommend({...direct,locked:[1]})).evaluated,1);
});

test('cancellation during the substitution beam prevents additional Live simulations',async()=>{
  const controller=new AbortController();
  let calls=0, scored=0;
  await assert.rejects(recommend({board,bench,legal,profile:'deep',signal:controller.signal,
    evaluate:(...args)=>{calls++;return evaluate(...args);},
    scoreRoster:()=>{
      if (++scored===1) setTimeout(()=>controller.abort(),0);
      return ()=>({combat:0,stack:0});
    }
  }),{name:'AbortError'});
  assert.equal(calls,1);
  assert.ok(scored>0 && scored<20);
});
