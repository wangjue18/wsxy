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
import { layout,loadRuntime,makeContext,analyze,verify } from '../src/tactics/runtime.js';
import { timeline } from '../src/tactics/replay.js';

// Opt-in. WSYX_TEST_LIVE may point to the built vendored fork or an extracted packaged arknights-live.exe.
// The anonymous fixtures ship inside the vendored fork source and are never copied into the package.
const root=process.env.WSYX_TEST_LIVE;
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
      const r=await analyze(rt,snap,{profile:'quick'});
      assert.equal(r.evaluated,12); assert.equal(r.seeds,2);
      assert.ok(r.guard.leaks<=r.baseline.leaks && r.stack.layers>=r.baseline.layers);
      assert.ok(r.tiles.some(cell=>cell.x>=2 && cell.x<=5));
      assert.equal(r.scores.length,r.evaluated);
      if (mode==='multi') {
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
        const review=await verify(rt,snap,r,{bond:'',cap:'any'});
        assert.equal(review.seeds,6);
        assert.ok(Number.isFinite(review.results.baseline.layers));
        assert.ok(Number.isFinite(review.results.guard.leaks));
      }
      await assert.rejects(analyze(rt,{...snap,isSelf:false}),/仅对本席/);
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
