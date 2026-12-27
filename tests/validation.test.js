import test from 'node:test';
import assert from 'node:assert/strict';
import {collectRoundValidation,assistanceObservation,observedLayers,compareObservedRound,replayValidationInputs,snapshotAlignment} from '../src/tactics/validation.js';
import {bossFightSummary} from '../src/tactics/boss.js';
import {layout,loadRuntime,analyze} from '../src/tactics/runtime.js';
import {fileURLToPath} from 'node:url';

test('offline audit pairs the last prep with the first next prep and authoritative personal result',()=>{
  const snap=n=>({bonds:[{id:'A',layers:n}],board:[],bench:[],actualBattle:null});
  const frames=[
    {round:1,phase:'prep',n:1},{round:1,phase:'prep',n:4},
    {round:1,phase:'battle',n:5},{round:1,phase:'waiting',n:8},
    {round:2,phase:'prep',n:10,result:{kills:8,leaks:2,loss:0}},
    {round:2,phase:'waiting',n:20},
    {round:2,phase:'prep',n:100},{round:2,phase:'battle',n:101},
  ];
  const engine={push(f){this.current={...f,covenants:[{id:'A',stackCount:f.n}],assistances:[]};
    return f.result?[{kind:'result',state:{round:1,battle:f.result}}]:[];}};
  const rows=collectRoundValidation(engine,frames,e=>({round:e.current.round,seat:1,snapshot:snap(e.current.n)}));
  assert.equal(rows[0].entry.snapshot.bonds[0].layers,4);
  assert.equal(rows[0].layers.byBond.A,6,'later purchases must not inflate the preceding round');
  assert.equal(rows[0].actual.leaks,2,'personal leaks are distinct from zero team HP loss');
  assert.equal(rows[0].entry.snapshot.actualBattle,null);
  assert.equal(rows[1].actual,null,'a truncated recording is not a zero-leak result');
  assert.equal(rows[1].layers.status,'missing');
  const before={board:[{uid:1,x:2},{uid:2,x:3}],summons:[{ownerUid:2,x:4},{ownerUid:1,x:5}]};
  assert.equal(snapshotAlignment(before,{board:before.board.toReversed(),summons:before.summons.toReversed()}).status,'matched');
  assert.deepEqual(snapshotAlignment(before,{...before,board:[{uid:1,x:3},{uid:2,x:2}]}).fields,['board']);
  assert.equal(snapshotAlignment(before,null).status,'unavailable');
});

test('assistance observations require settlement and flag inconsistent counts',()=>{
  const a={status:'settled',hasSettlement:true,players:[{seat:1,leaks:5,caught:3,finalLeaks:1,timeoutLeaks:1}],defenders:[{seat:1,caught:7}]};
  assert.equal(assistanceObservation({...a,hasSettlement:false},1),null);
  assert.equal(assistanceObservation(a,2),null);
  assert.deepEqual(assistanceObservation(a,1),{leaks:5,saved:3,final:1,timeout:1,conserved:true,defended:7});
  a.players[0].caught=4;assert.equal(assistanceObservation(a,1).conserved,false);
});

test('unknown layer tables and newly introduced bonds are not fabricated as zero',()=>{
  const snapshot={bonds:[{id:'A',layers:5},{id:'B',layers:3}]};
  assert.equal(observedLayers(snapshot,null).status,'missing');
  const observed=observedLayers(snapshot,{A:2,C:4});
  assert.equal(observed.byBond.A,-3);assert.deepEqual(observed.introduced,['C']);
  assert.deepEqual(observed.missing,['B']);assert.equal(observed.positive,0);
  assert.equal(observed.status,'partial');
});

test('validation reports empirical sample ranges without treating them as guarantees',()=>{
  const row=compareObservedRound({entry:{round:1,seat:1,snapshot:{board:[],bench:[]}},actual:{leaks:3},
    layers:{byBond:{A:7}},assistance:null},{leaks:1,layers:4,byBond:{A:4}},
    [{leaks:0,gains:{A:3}},{leaks:2,gains:{A:5}}]);
  assert.equal(row.actualLeaksInSampleRange,false);assert.equal(row.leakError,-2);
  assert.equal(row.layers.byBond.A.observed,7);assert.equal(row.layers.byBond.A.max,5);
  const timed=compareObservedRound({entry:{round:9,seat:1,snapshot:{board:[],bench:[]}},
    actual:{kills:7,leaks:2},layers:{byBond:{}},assistance:null},
    {leaks:4,layers:0,byBond:{},timeoutRate:1},[{leaks:4,gains:{}}],11);
  assert.equal(timed.observedCountDifference,2);
  assert.equal(timed.predicted.timeoutRate,1,'timed-out model counts need separate interpretation');
});

test('Boss timeouts are never reported as kills and real damage keeps its source',()=>{
  const f={round:15,simKillWallSec:200,killRatePct:0,modeT:{seats:{1:{seat:1,simAtTRealMean:12,real:{total:20,source:'reported'}}}}};
  assert.equal(bossFightSummary(f).simulated,null);
  assert.equal(bossFightSummary(f).end,200);
  assert.equal(bossFightSummary({...f,killRatePct:33}).simulated,null,'legacy mixed samples have no valid conditional mean');
  assert.equal(bossFightSummary({...f,killRatePct:33,successfulKillWallSec:175}).simulated,175);
  assert.equal(bossFightSummary({...f,killRatePct:100,simKillWallSec:150}).simulated,150);
  assert.deepEqual(bossFightSummary(f).players,[{seat:1,damage:12,actualDamage:20,source:'reported'}]);
});

test('sample observers cannot change a Live prediction or its input',
  {skip:!process.env.WSYX_TEST_LIVE},async()=>{
  const paths=layout(process.env.WSYX_TEST_LIVE);
  const file=fileURLToPath(new URL('../upstreams/arknights-live/scripts/fixtures/records/fixture-v3_1_1-single-full.jsonl',import.meta.url));
  const input=replayValidationInputs(paths,file)[0],original=structuredClone(input.entry.snapshot);
  const rt=await loadRuntime(paths,input.entry.gameVersion);
  try {
    let calls=0;
    const result=await analyze(rt,input.entry.snapshot,{simulateOnly:true,onSamples:batch=>{
      calls++;assert.equal(batch.seeds.length,12);
      for(const run of batch.runs)run.leaks=999;
      batch.board[0].x=999;
    }});
    assert.equal(calls,1);assert.ok(result.baseline.leaks<999);
    assert.deepEqual(input.entry.snapshot,original);
  } finally {await rt.close();}
});
