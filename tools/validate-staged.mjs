import {mkdir,writeFile,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {layout,loadRuntime,analyze,evaluateLayoutSamples} from '../src/tactics/runtime.js';
import {timeline} from '../src/tactics/replay.js';
import {boardSignature} from '../src/tactics/overlay-live.js';
import {scoreRuns,rankLayouts} from '../src/tactics/placement.js';
import assert from 'node:assert/strict';

const args=process.argv.slice(2),cases=[];
let root='upstreams/arknights-live',out;
for(let i=0;i<args.length;i++) {
  if(args[i]==='--live')root=args[++i];
  else if(args[i]==='--out')out=args[++i];
  else if(args[i]==='--case') {
    const file=resolve(args[++i]),rounds=args[++i].split(',').map(Number);
    if(!rounds.length||!rounds.every(r=>Number.isInteger(r)&&r>=1&&r<=13))throw Error('回合须为 1 至 13');
    cases.push({file,rounds});
  } else throw Error('未知参数 '+args[i]);
}
if(!out||!cases.length)throw Error('用法 node tools/validate-staged.mjs --out <目录> --case <单局.jsonl> <7,8,12>');
await mkdir(out,{recursive:true});
const paths=layout(root),reports=[],goals=['guard','stack','balance'];
const metric=s=>({leaks:s.leaks,layers:s.layers,worst:s.worst,swaps:s.swaps,changes:s.changes});
for(const [recording,selected]of cases.entries()) {
  const info=await stat(selected.file);
  if(!info.isFile()||info.size>64*1024*1024)throw Error('需要不超过 64 MiB 的单局文件');
  const rows=timeline(paths,selected.file);
  for(const round of selected.rounds) {
    const snapshot=rows.find(r=>!r.effect&&r.entry.round===round)?.entry.snapshot;
    if(!snapshot)throw Error('找不到指定回合的战前局面');
    const rt=await loadRuntime(paths,snapshot.gameVersion),batches=new Map();
    const original=structuredClone(snapshot),started=performance.now();
    try {
      const result=await analyze(rt,snapshot,{profile:'normal',staged:true,onSamples:batch=>{
        const key=boardSignature(batch.board);
        const cached=batches.get(key)??{board:batch.board,runs:new Map()};
        batch.seeds.forEach((seed,i)=>{
          assert.ok(!cached.runs.has(seed),'初筛种子不得重复运行');cached.runs.set(seed,batch.runs[i]);
        });
        batches.set(key,cached);
      }});
      const stagedSeconds=(performance.now()-started)/1000;
      const seeds=Array.from({length:12},(_,i)=>i+1),complete=[];
      let added=0;
      for(const cached of batches.values()) {
        const missing=seeds.filter(s=>!cached.runs.has(s));
        if(missing.length) {
          const runs=await evaluateLayoutSamples(rt,snapshot,cached.board,missing);
          missing.forEach((seed,i)=>cached.runs.set(seed,runs[i]));added+=runs.length;
        }
        const originalScore=result.scores.find(s=>boardSignature(s.board)===boardSignature(cached.board));
        complete.push({...scoreRuns(seeds.map(seed=>cached.runs.get(seed))),board:cached.board,
          changes:cached.board.filter((u,i)=>u.uid!==snapshot.board[i].uid||u.x!==snapshot.board[i].x||u.y!==snapshot.board[i].y||u.dir!==snapshot.board[i].dir).length,
          swaps:cached.board.filter((u,i)=>u.uid!==snapshot.board[i].uid).length,
          ...(originalScore?{selected:true}:{selected:false})});
      }
      assert.equal(result.simulations+added,complete.length*12);
      assert.deepEqual(snapshot,original);
      await writeFile(join(out,`candidates-${recording+1}-R${round}.json`),JSON.stringify({
        scores:complete,samples:[...batches.values()].map(b=>({board:b.board,
          runs:seeds.map(seed=>b.runs.get(seed))})),
      },null,2)+'\n');
      const full=rankLayouts(complete,{}),checks={},verification=new Map();
      for(const goal of goals)for(const score of [result[goal],full[goal]]) {
        const key=boardSignature(score.board);
        if(!verification.has(key))verification.set(key,scoreRuns(await evaluateLayoutSamples(rt,snapshot,score.board,
          Array.from({length:20},(_,i)=>1001+i))));
      }
      for(const goal of goals) {
        const chosen=result[goal],reference=full[goal];
        checks[goal]={chosen:metric(chosen),exhaustive:metric(reference),
          sameLayout:boardSignature(chosen.board)===boardSignature(reference.board),
          referenceWasDiscarded:!reference.selected,
          verification:{chosen:metric(verification.get(boardSignature(chosen.board))),
            exhaustive:metric(verification.get(boardSignature(reference.board)))}};
      }
      const pilotRuns=[...batches.values()].map(b=>seeds.slice(0,4).map(s=>b.runs.get(s)));
      const report={recording:recording+1,round,board:snapshot.board.length,bench:snapshot.bench.length,
        candidates:complete.length,finalists:result.scores.length,simulations:result.simulations,exhaustiveSimulations:complete.length*12,
        stagedSeconds,variablePilotCandidates:pilotRuns.filter(r=>new Set(r.map(x=>x.leaks)).size>1||
          new Set(r.map(x=>Object.values(x.gains).reduce((a,b)=>a+b,0))).size>1).length,
        substitutionCandidates:complete.filter(s=>s.swaps).length,checks};
      reports.push(report);
      console.log(JSON.stringify(report));
      await writeFile(join(out,'quality.json'),JSON.stringify(reports,null,2)+'\n');
    } finally {await rt.close();}
  }
}
const text=['# 四样本初筛质量核对','',
  '固定分阶段搜索生成的同一批候选，为被淘汰方案补足相同的 12 个种子，再按原三目标排序。单独使用 1001–1020 的 20 个种子复测双方选中摆位，复测结果不用于重新选择。该比较隔离初筛误差，未证明候选生成已找到全局最优。', '',
  '| 录像/回合 | 候选/精评 | 换人候选 | 初筛有波动候选 | 分阶段/全量场数 | 被淘汰的全量最优目标 |',
  '|---|---:|---:|---:|---:|---|'];
for(const r of reports)text.push(`| ${r.recording}/R${r.round} | ${r.candidates}/${r.finalists} | ${r.substitutionCandidates} | ${r.variablePilotCandidates} | ${r.simulations}/${r.exhaustiveSimulations} | ${goals.filter(g=>r.checks[g].referenceWasDiscarded).join('、')||'无'} |`);
text.push('','逐目标的 12 样本评分及独立复测见 quality.json。等价评分下的摆位不同需要与指标损失区分，不能只按方案签名统计失败。');
await writeFile(join(out,'QUALITY.md'),text.join('\n')+'\n');
