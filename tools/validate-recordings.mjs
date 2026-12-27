// Explicit local files only. No record-directory scanning or network access.
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {layout,loadRuntime,analyze} from '../src/tactics/runtime.js';
import {replayValidationInputs} from '../src/tactics/validation.js';
import {compareObservedRound} from '../src/tactics/validation.js';
import {simulateBoss} from '../src/tactics/boss.js';
import {readFileSync} from 'node:fs';
import {recordId} from '../src/core/record.js';

const args=process.argv.slice(2),files=[];
let root='upstreams/arknights-live',out,withBoss=false;
for(let i=0;i<args.length;i++) {
  if(args[i]==='--live')root=args[++i];
  else if(args[i]==='--out')out=args[++i];
  else if(args[i]==='--boss')withBoss=true;
  else if(args[i].startsWith('--'))throw Error('未知参数 '+args[i]);
  else files.push(resolve(args[i]));
}
if(!out||!files.length)throw Error('用法 node tools/validate-recordings.mjs --out <目录> [--boss] <单局.jsonl> ...');
const paths=layout(root),reports=[];
await mkdir(out,{recursive:true});
for(const [index,file]of files.entries()) {
  const info=await stat(file);
  if(!info.isFile()||info.size>64*1024*1024)throw Error('需要不超过 64 MiB 的单局文件');
  const inputs=replayValidationInputs(paths,file),rows=[],runtimes=new Map();
  const report={recording:index+1,rounds:rows,boss:null};
  reports.push(report);
  try {
    for(const input of inputs) {
      const version=input.entry.gameVersion;
      if(!runtimes.has(version))runtimes.set(version,await loadRuntime(paths,version));
      const rt=runtimes.get(version),samples=[];
      const result=await analyze(rt,input.entry.snapshot,{profile:'normal',simulateOnly:true,
        onSamples:batch=>samples.push(...batch.runs)});
      const row=compareObservedRound(input,result.baseline,samples);
      row.assumptions=result.assumptions;
      rows.push(row);
      console.log(JSON.stringify({recording:index+1,round:row.round,actual:row.actual?.leaks??null,
        predicted:row.predicted.leaks,layers:row.predicted.layers,observedLayers:row.layers.positive??null}));
      await writeFile(join(out,'accuracy.json'),JSON.stringify(reports,null,2)+'\n');
    }
  } finally {for(const rt of runtimes.values())await rt.close();}
  if(withBoss) {
    const source=recordId('arknights-live',readFileSync(file,'utf8'));
    try{report.boss={status:'completed',fights:await simulateBoss(paths,file,source)};}
    catch(error){report.boss={status:'failed',message:error.message};}
    await writeFile(join(out,'accuracy.json'),JSON.stringify(reports,null,2)+'\n');
  }
}
const text=['# 录像与实战结算核对','',
  '使用最后一个本席战前局面，仅评估原阵容，每轮 12 次。事后结果不进入推演输入。样本最小至最大值仅描述本次种子，不是实战保证或置信区间。',
  '', '叠层观察截至下一回合首次进入休整期，可能包含协防和队友收益。逐盟约对照只使用两端均可观测的层数，缺失与新出现盟约单列于 JSON，不伪造零值。', ''];
for(const report of reports) {
  text.push('## 录像 '+report.recording,'',
    '| 回合 | 个人实漏 | 模型均漏 | 模型漏怪范围 | 观察正增层数 | 模型整回合增层 | 本席协防接怪 |',
    '|---|---:|---:|---|---:|---:|---:|');
  for(const r of report.rounds)text.push(`| R${r.round} | ${r.actual?.leaks??'缺失'} | ${r.predicted.leaks.toFixed(2)} | ${r.predicted.minLeaks}–${r.predicted.maxLeaks} | ${r.layers.positive??'缺失'}${r.layers.status==='partial'?'（部分）':''} | ${r.predicted.layers.toFixed(2)} | ${r.assistance?.defended??'未知'} |`);
  const paired=report.rounds.filter(r=>r.actual),outside=paired.filter(r=>!r.actualLeaksInSampleRange);
  text.push('',`已配对 ${paired.length} 回合，${outside.length} 回合实漏在本次模拟范围之外。`,
    `个人漏怪均值绝对误差 ${(paired.reduce((n,r)=>n+Math.abs(r.leakError),0)/(paired.length||1)).toFixed(2)}。`, '');
  if(report.boss){text.push('### Boss 事后推演','');
    if(report.boss.status==='failed')text.push(report.boss.message,'');
    else {text.push('| 回合 | 首领 | 实战秒 | 模型击杀秒 | 击杀率 |','|---|---|---:|---:|---:|');
      for(const f of report.boss.fights)text.push(`| R${f.round} | ${f.name} | ${f.real} | ${f.simulated??'未击杀'} | ${f.rate} |`);
      text.push('','使用实战血池、分组与时长，是事后模型核对，不是战前预测。');}}
}
await writeFile(join(out,'ACCURACY.md'),text.join('\n')+'\n');
