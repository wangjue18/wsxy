import {simulateBoss} from '../src/tactics/boss.js';
import {readFileSync} from 'node:fs';
import {recordId} from '../src/core/record.js';
import {prepareWaves,battleSnapshot} from '../src/tactics/waves.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditPredictions } from '../src/tactics/prediction.js';
import { forecast } from '../src/tactics/forecast.js';
import { checkEntry } from '../src/tactics/feed.js';
import { layout,loadRuntime,makeContext,analyze,verify,replayEngine } from '../src/tactics/runtime.js';
import { createRoundLayerEvaluator } from '../src/tactics/round-layers.js';
import { timeline } from '../src/tactics/replay.js';

// Opt-in. WSXY_TEST_LIVE may point to the built vendored fork or an extracted packaged arknights-live.exe.
// The anonymous fixtures ship inside the vendored fork source and are never copied into the package.
const root=process.env.WSXY_TEST_LIVE;
const fixtures=fileURLToPath(new URL('../upstreams/arknights-live/',import.meta.url));
test('Live v0.3.1 single and multi preparation views, pre-use predictions and battle simulation',
  {skip:!root,timeout:300000},async t=>{
    const paths=layout(root);
    const rt=await loadRuntime(paths,'V3_1_1');
    t.after(()=>rt.close());
    for (const mode of ['single','multi']) {
      const file=join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-'+mode+'-full.jsonl');
      const rows=timeline(paths,file);
      const rounds=rows.filter(row=>!row.effect);
      assert.equal(rounds.length,15);
      for (const r of rounds) checkEntry(r.entry);
      assert.equal(rounds[0].entry.waves.length,15);
      const events=rows.filter(row=>row.effect);
      assert.equal(events.length,21);
      const report=auditPredictions(rows,e=>makeContext(rt,checkEntry(e)));
      assert.equal(report.reduce((n,r)=>n+r.total,0),events.length);
      assert.deepEqual(report.find(r=>r.name==='拟态物质').certain,{n:1,hit:1});
      if (mode==='single') {
        // The observed refresh contains a duplicate outside the current model's primary window.
        assert.deepEqual(report.find(r=>r.name==='人事部记录').misses,[13]);
      }
      for (const {entry,uid,effect,outcome,advanced} of events) {
        assert.ok(outcome.length>0);
        const ctx=makeContext(rt,checkEntry(entry));
        const pred=forecast(effect,ctx,uid,advanced);
        if (pred.status==='certain' || pred.status==='conditional') {
          assert.deepEqual(pred.values.toSorted(),outcome.toSorted());
        }
        if (effect==='拟态物质') assert.equal(pred.status,'certain');
        // Consecutive merges can leave the previous (already public) offer on screen.
        if (effect==='三连发现') {
          assert.equal(outcome.length,3);
          assert.notDeepEqual(entry.options,outcome);
        }
        assert.equal(Object.hasOwn(ctx,'outcome'),false);
      }
      const selected=rounds.find(row=>row.entry.round===(mode==='single'?3:8));
      const snap=checkEntry(selected.entry).snapshot;
      const original=structuredClone(snap);
      const r=await analyze(rt,snap,{profile:'quick'});
      assert.deepEqual(snap,original);
      assert.equal(r.benchEvaluated,r.scores.filter(s=>s.swaps).length);
      if (!snap.bench.length) assert.equal(r.benchEvaluated,0);
      assert.equal(r.evaluated,12); assert.equal(r.seeds,10);
      assert.equal(r.search.iterations,1800);
      assert.ok(r.search.scored>r.evaluated && r.search.submitted>=1 && r.search.submitted<=3);
      assert.ok(r.guard.leaks<=r.baseline.leaks && r.stack.layers>=r.baseline.layers);
      assert.ok(r.tiles.some(cell=>cell.x>=2 && cell.x<=5));
      assert.equal(r.scores.length,r.evaluated);
      assert.ok(r.scores.some(score=>score.leaks>0),'夹具应包含确有漏怪的摆位');
      for (const score of r.scores) {
        if (score.leaks>0) {
          assert.equal(typeof score.diagnosis?.summary,'string');
          assert.ok(score.diagnosis.details.length>0 && score.diagnosis.topLeaked.length>0);
        } else assert.equal(score.diagnosis,undefined);
      }
      const teammateSnap={...snap,seat:snap.seat===1?2:1,isSelf:false,cmdUses:[],actualBattle:null,
        roundStats:{refreshes:0,buys:0,sells:0,spent:0,gainedChess:0,arts:0}};
      const teammate=await analyze(rt,teammateSnap,{profile:'quick',locked:snap.board.map(u=>u.uid)});
      assert.equal(teammate.evaluated,1);
      assert.equal(teammate.search.iterations,0);
      assert.ok(teammate.assumptions.some(x=>x.includes('队友')));
      assert.ok(Number.isFinite(teammate.baseline.leaks) && Number.isFinite(teammate.baseline.layers));
      if (mode==='multi') {
        // Battle gains are already committed inside roundLayers(); adding p.layerGains again
        // would double this round (124 instead of 65 on the pinned fixture).
        assert.equal(r.baseline.layers,65.2);
        assert.equal(r.baseline.byBond.skillfulShip,15);
        assert.ok(Object.keys(r.baseline.byUnit||{}).length>0);
        assert.ok(Object.keys(r.baseline.byStage||{}).includes('battle'));
        const first=rounds[0].entry;
        const {tips}=prepareWaves(first,makeContext(rt,first));
        assert.ok(tips.some(t=>t.reason.includes('胄')));
        const frequency=tips.find(t=>t.reason.includes('频次'));
        assert.deepEqual(frequency.rounds,[8,9,12]);
        assert.deepEqual(frequency.notes.find(n=>n.text.includes('傀儡')).rounds,[8]);
        assert.deepEqual(frequency.notes.find(n=>n.text.includes('余烬')).rounds,[9]);
        const future=await analyze(rt,battleSnapshot(selected.entry,9),{profile:"quick",locked:snap.board.map(u=>u.uid)});
        assert.equal(future.evaluated,1);
        assert.equal(rounds[7].review.kind,"assist");
        assert.equal(rounds[7].entry.support.length,2);
        assert.equal(rounds[13].review.kind,"boss");
        assert.ok(!Object.hasOwn(rounds[7].entry,"review"));
        const fights=await simulateBoss(paths,file,recordId("arknights-live",readFileSync(file,"utf8")));
        assert.deepEqual(fights.map(f=>f.round),[14,15]);
        assert.ok(fights.every(f=>f.real>0 && f.players.length>0));
        assert.ok(r.benchEvaluated>0 && r.benchEvaluated<r.evaluated);
        const fixed=await analyze(rt,snap,{profile:'quick',allowBench:false});
        assert.equal(fixed.benchEvaluated,0);
        assert.deepEqual(fixed.baseline,r.baseline);
        assert.ok(fixed.scores.every(s=>s.board.every((u,i)=>u.uid===snap.board[i].uid)));
        // The fixture has two 风丸. Bringing W in for one keeps the other,
        // activates 迅捷 and preserves the existing balance of 15 layers.
        const switched=r.scores.find(s=>s.board.some((u,i)=>u.uid===164 && snap.board[i].uid===188));
        assert.ok(switched);
        assert.deepEqual(switched.bondChanges,[{id:'swiftShip',from:0,to:1}]);
        assert.equal(switched.board.find(u=>u.uid===164).fromSlot,5);
        let submitted=0;
        const capture={...rt,pool:{submit(type,input){
          const player=input.spec.players[0];
          assert.ok(player.units.some(u=>u.uid===164 && u.kind==='chess'));
          assert.ok(player.units.some(u=>u.uid===190));
          assert.ok(!player.units.some(u=>u.uid===188));
          assert.equal(player.bench.find(u=>u.uid===188).idx,5);
          assert.ok(!player.bench.some(u=>u.uid===164));
          assert.deepEqual(player.bonds.swiftShip,{active:true,count:2,tier:1,layers:15});
          submitted++;
          return rt.pool.submit(type,input);
        }}};
        const checked=await verify(capture,snap,{scores:[switched]},{});
        assert.equal(submitted,20);
        assert.ok(Number.isFinite(checked.results.guard.layers));
        assert.deepEqual(snap,original);
        const review=await verify(rt,snap,r,{bond:'',cap:'any'});
      assert.equal(review.seeds,20);
        assert.ok(Number.isFinite(review.results.baseline.layers));
        assert.ok(Number.isFinite(review.results.guard.leaks));
      }
      await assert.rejects(analyze(rt,{...snap,phase:'battle'}),/仅对本席或观战队友/);
      await assert.rejects(analyze(rt,{...snap,waveActions:[]}),/波次/);
    }
  });

test('counter recommendations use names available in both supported Live data sets',{skip:!root},async()=>{
  const {bosses,types,encounters}=await import('../src/tactics/counters.js');
  const rules=[...Object.values(types),...Object.values(bosses),
    ...encounters.map(([,text,units=[],items=[]])=>({units,items}))];
  for (const version of ['v3_1','v3_1_1']) {
    const tables={
      bosses:Object.keys(bosses),
      enemies:encounters.flatMap(([names])=>names),
      chess:rules.flatMap(r=>r.units),
      items:rules.flatMap(r=>r.items)
    };
    for (const [table,names] of Object.entries(tables)) {
      const file=join(layout(root).sim,'data','versions','act3autochess-'+version,table+'.json');
      const data=Object.values(JSON.parse(readFileSync(file,'utf8')));
      const known=new Set(data.map(x=>x.name));
      for (const name of names) assert.ok(known.has(name),version+' '+table+' '+name);
    }
  }
});

test('round-boundary layer gains use real content handlers and respond to placement',{skip:!root,timeout:30000},async()=>{
  const paths=layout(root);
  const rt=await loadRuntime(paths,'V3_1_1');
  try {
    const rows=timeline(paths,join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-single-full.jsonl'));
    let snap=null;
    for (const row of rows) {
      const s=checkEntry(row.entry).snapshot;
      if (s?.isSelf && s.phase==='prep' && s.round===11 && s.board.length===8 && s.board.some(u=>u.uid===217)) { snap=s; break; }
    }
    assert.ok(snap, '缺少含帕拉斯（uid=217）的第 11 回合休整期夹具');
    const {gd}=rt.spec.getGameData(rt.ctx,snap.modeId);
    const result={unitsEnd:snap.board.map(u=>({uid:u.uid,defId:u.chessId,alive:true})),layerGains:{},tempLayerGains:{},perfect:true,leaked:[]};
    const base=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)(result).gains;
    assert.deepEqual(base,{miraShip:9,skillfulShip:18});
    const i=snap.board.findIndex(u=>u.uid===217);
    const turned={...snap,board:snap.board.map((u,j)=>j===i?{...u,dir:(u.dir+1)%4}:u)};
    const changed=createRoundLayerEvaluator(rt.roundLayerSupport,gd,turned,rt.ctx.ds)(result).gains;
    assert.deepEqual(changed,{ursusShip:9,miraShip:9,skillfulShip:9});
    assert.notDeepEqual(changed,base);
  } finally { await rt.close?.(); }
});

test('round-boundary replay verifies Jessica fixed pager grants only enter R4/7/10/13 prep',{skip:!root,timeout:60000},async()=>{
  const paths=layout(root);
  const rt=await loadRuntime(paths,'V3_1_1');
  try {
    const rows=timeline(paths,join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-single-full.jsonl'));
    const observed=[];
    for(const row of rows){
      if(row.effect)continue;
      const source=checkEntry(row.entry).snapshot;
      if(!source?.isSelf||source.phase!=='prep'||source.round<1||source.round>13)continue;
      const snap={...source,bandId:'band_jesica',commandEffectId:'aceffect_band_18'};
      const {gd}=rt.spec.getGameData(rt.ctx,snap.modeId);
      const result={unitsEnd:snap.board.map(u=>({uid:u.uid,defId:u.chessId,alive:true})),layerGains:{},tempLayerGains:{},perfect:true,leaked:[]};
      const ledger=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)(result);
      observed.push({round:source.round,items:ledger.grantedItems,chess:ledger.grantedChess});
    }
    const expected=new Set([3,6,9,12]);
    assert.deepEqual(observed.map(x=>x.round),Array.from({length:13},(_,i)=>i+1),'应覆盖R1–R13每个休整期');
    for(const row of observed){
      assert.deepEqual(row.chess,[],`R${row.round}：新获得的干员应走独立获得计数，不应被当作用具发放`);
      if(expected.has(row.round)){
        assert.deepEqual(row.items,[{id:'chess_item_4_01_e_a',name:'寻呼模块',stage:'nextPrep'}],
          `R${row.round}结算后进入R${row.round+1}休整期的onPrepStart，应恰好获得1个固定寻呼模块`);
      }else{
        assert.deepEqual(row.items,[],`R${row.round}结算进入R${row.round+1}不应提前或重复赠装`);
      }
    }
  } finally { await rt.close?.(); }
});

test('mechanic with tied largest bonds uses per-sample randomness and skips unknown shared stock',{skip:!root},async t=>{
  const rt=await loadRuntime(layout(root),'V3_1_1');
  t.after(()=>rt.close());
  const modeId='mode_multi_abyss';
  const {gd}=rt.spec.getGameData(rt.ctx,modeId);
  // Synthetic 机械师 / 灰喉 / 余. Three in one row enable SERVER_MOST_BOND.
  const board=['chess_char_6_15_a','chess_char_1_07_a','chess_char_4_07_a'].map((chessId,i)=>
    ({uid:i+1,chessId,x:4,y:4+i,dir:1,items:[]}));
  const snap={round:11,seat:1,modeId,shopLevel:6,board,bench:[],bonds:[]};
  const result={unitsEnd:board.map(u=>({uid:u.uid,defId:u.chessId,alive:true})),
    layerGains:{},tempLayerGains:{},perfect:true,leaked:[]};
  const streams=[];
  const support={...rt.roundLayerSupport,metaRng(seed){
    const rng=rt.roundLayerSupport.metaRng(seed);
    streams.push(rng.state());
    return rng;
  }};
  const evaluate=createRoundLayerEvaluator(support,gd,snap,rt.ctx.ds);
  const ledger=evaluate(result,102);
  assert.equal(ledger.skippedChessRoll,true);
  assert.deepEqual(ledger.gains,{});
  assert.deepEqual(evaluate(result,102),ledger);
  evaluate(result,103);
  assert.equal(streams[0],streams[1]);
  assert.notEqual(streams[0],streams[2]);
  const split={...snap,board:[board[0],board[1],{...board[2],x:5}]};
  assert.equal(createRoundLayerEvaluator(support,gd,split,rt.ctx.ds)(result,102).skippedChessRoll,undefined);
  assert.deepEqual(snap.bench,[]);
});

test('Live counts operators gained without a purchase in roundStats for wind trait',{skip:!root,timeout:30000},()=>{
  const {engine,frames}=replayEngine(layout(root),join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-multi-full.jsonl'));
  let observed=false;
  for (const f of frames) {
    engine.push(f); const s=engine.current;
    if (s.round!==7 || s.phase!=='prep') continue;
    const stats=engine.roundActionStats;
    if (stats.buys===0 && stats.gainedChess>0) { observed=true; break; }
  }
  assert.equal(observed,true,'非购买的干员获得（如寻呼模块）也必须计入本回合 gainedChess');
});

test('prep-start random equipment pools skip unknown grants instead of aborting layer replay',{skip:!root,timeout:30000},async t=>{
  const rt=await loadRuntime(layout(root),'V3_1_1');
  t.after(()=>rt.close());
  const {gd}=rt.spec.getGameData(rt.ctx,'mode_multi_abyss');
  // 异客的 SERVER_POOL_EQUIP.onPrepStart rolls an equip pool. Its live stock
  // is absent from a prep snapshot, so the shadow evaluator must record an
  // unmodelled random gift rather than failing the whole placement search.
  const board=[{uid:1,chessId:'chess_char_4_24_a',x:4,y:4,dir:1,items:[]}];
  const snap={round:5,seat:2,modeId:'mode_multi_abyss',shopLevel:6,board,bench:[],bonds:[]};
  const result={unitsEnd:board.map(u=>({uid:u.uid,defId:u.chessId,alive:true})),
    layerGains:{},tempLayerGains:{},perfect:true,leaked:[]};
  const ledger=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)(result,102);
  assert.equal(ledger.skippedEquipRoll,true);
  assert.equal(ledger.skippedChessRoll,undefined);
  assert.deepEqual(ledger.gains,{});
});

test('round-start projector can promote its holder without shared pool.take/give',{skip:!root,timeout:30000},async t=>{
  const rt=await loadRuntime(layout(root),'V3_1_1');
  t.after(()=>rt.close());
  const {gd}=rt.spec.getGameData(rt.ctx,'mode_multi_abyss');
  // 博士投影：装备后下个回合开始时销毁并使持有者晋升精锐。晋升会调用
  // shared pool.take()；快照没有公共库存，应返回 0 而不是缺少方法中断。
  const board=[{uid:1,chessId:'chess_char_1_09_a',x:4,y:4,dir:1,items:['chess_item_5_04_e_a']}];
  const snap={round:11,seat:2,modeId:'mode_multi_abyss',shopLevel:6,board,bench:[],bonds:[]};
  const result={unitsEnd:board.map(u=>({uid:u.uid,defId:u.chessId,alive:true})),
    layerGains:{},tempLayerGains:{},perfect:true,leaked:[]};
  const ledger=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)(result,1);
  assert.equal(typeof ledger.gains,'object');
  assert.equal(ledger.skippedEquipRoll,undefined);
});

test('Carda facing left does not shoot a slug she blocks behind her',{skip:!root,timeout:30000},async()=>{
  const snap=JSON.parse(readFileSync(new URL('./fixtures/cardara-facing-left-r1.json',import.meta.url),'utf8'));
  const rt=await loadRuntime(layout(root),snap.gameVersion);
  try {
    const built=rt.spec.buildSpecFromSnapshot(snap,rt.ctx);
    const seed=1*1009+snap.round*37+snap.seat;
    const r=await rt.pool.submit('battle',{spec:{...built.spec,seed},players:[built.playerId]}).promise;
    assert.equal(r.crashed,false); assert.equal(r.errors?.length||0,0);
    const p=r.result.perPlayer[built.playerId];
    assert.equal(r.result.reason,'timeout');
    const counts={};
    for (const leak of p.leaked) if (leak.counted!==false) counts[leak.enemyKey]=(counts[leak.enemyKey]||0)+1;
    assert.deepEqual(counts,{enemy_1195_sfyin:1,enemy_1007_slime:1});
  } finally { await rt.close?.(); }
});

test('DIY and transfer bondList operators count as 炎 in battle and round layers',{skip:!root,timeout:60000},async()=>{
  const paths=layout(root);
  const rt=await loadRuntime(paths,'V3_1_1');
  try {
    const rows=timeline(paths,join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-single-full.jsonl'));
    let original=null;
    for (const row of rows) {
      const s=checkEntry(row.entry).snapshot;
      if (s?.isSelf && s.phase==='prep' && s.round===11 && s.board.length===8 && s.board.some(u=>u.uid===217)) { original=s; break; }
    }
    assert.ok(original);
    const snap=structuredClone(original);
    const loadout=(chessId,extra={})=>{
      const c=rt.raw.chess[chessId];
      return {chessId,charId:c.charId,charType:0,skillIndex:0,potentialRank:5,currentEquip:'',cultivateEffectId:'',bondList:[],...extra};
    };
    snap.board=[
      {uid:9001,chessId:'chess_char_4_07_a',name:'余',x:5,y:5,dir:1,items:[],loadout:loadout('chess_char_4_07_a')},
      {uid:9002,chessId:'chess_char_2_24_a',name:'截云',x:5,y:6,dir:1,items:[],loadout:loadout('chess_char_2_24_a')},
      {uid:9003,chessId:'chess_char_6_diy1_a',name:'赤刃明霄陈',x:4,y:7,dir:1,items:[],loadout:{charType:3,charId:'char_1050_chen3',skillIndex:0,currentEquip:'',potentialRank:5,cultivateEffectId:'',bondList:['yanShip']}},
      {uid:9004,chessId:'chess_char_4_18_a',name:'霍尔海雅',x:4,y:8,dir:1,items:[],loadout:loadout('chess_char_4_18_a',{bondList:['yanShip']})},
      {uid:9005,chessId:'chess_char_2_17_a',name:'渡桥',x:4,y:9,dir:1,items:[],loadout:loadout('chess_char_2_17_a',{bondList:['yanShip']})},
    ];
    snap.bench=[]; snap.summons=[];
    snap.bonds=snap.bonds.map(b=>({...b,active:false,count:0,layers:0}));
    Object.assign(snap.bonds.find(b=>b.id==='yanShip'),{active:true,count:4,layers:0});
    const built=rt.spec.buildSpecFromSnapshot(snap,rt.ctx);
    const units=built.spec.players[0].units;
    assert.deepEqual(units.find(u=>u.uid===9003).diy,{charId:'char_1050_chen3',skillIndex:0});
    assert.deepEqual(units.find(u=>u.uid===9004).bondList,['yanShip']);
    const r=await rt.pool.submit('battle',{spec:{...built.spec,seed:42},players:[built.playerId]}).promise;
    assert.equal(r.crashed,false); assert.equal(r.errors?.length||0,0);
    const p=r.result.perPlayer[built.playerId];
    assert.ok((p.layerGains.yanShip||0)>0,`转炎后的霍尔海雅和自选陈应让炎在战斗中产生层数：${JSON.stringify(p.layerGains)}`);
    const {gd}=rt.spec.getGameData(rt.ctx,snap.modeId);
    const total=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)(p).gains;
    assert.ok((total.yanShip||0)>=(p.layerGains.yanShip||0));
    const metaOnly=createRoundLayerEvaluator(rt.roundLayerSupport,gd,snap,rt.ctx.ds)({...p,layerGains:{},tempLayerGains:{},unitsEnd:[]}).gains;
    assert.ok((metaOnly.yanShip||0)>=2,'转炎后的渡桥在休整期结束时按自身实际盟约加层');
  } finally { await rt.close?.(); }
});

test('a selected valid bond with zero pilot gains remains the explicit objective',
 {skip:!root,timeout:30000},async()=>{
 const paths=layout(root),row=timeline(paths,join(fixtures,'scripts','fixtures','records','fixture-v3_1_1-multi-full.jsonl')).find(x=>!x.effect&&x.entry.round===1);
 const snapshot=checkEntry(row.entry).snapshot,rt=await loadRuntime(paths,snapshot.gameVersion);
 try{
  const id=Object.keys(rt.raw.bonds).find(id=>!snapshot.bonds.some(b=>b.id===id&&b.count>0));
  const r=await analyze(rt,snapshot,{profile:'quick',targetBonds:[id],locked:snapshot.board.map(u=>u.uid)});
  assert.deepEqual(r.targetBonds,[id]);
  assert.ok(Object.hasOwn(r.baseline.byBond,id));
 }finally{await rt.close()}
});
