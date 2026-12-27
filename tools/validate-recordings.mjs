// Explicit local files only. No record-directory scanning or network access.
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {layout,loadRuntime,analyze} from '../src/tactics/runtime.js';
import {replayValidationInputs} from '../src/tactics/validation.js';
import {compareObservedRound} from '../src/tactics/validation.js';
import {formatAccuracyReport} from '../src/tactics/validation-report.js';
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
      const row=compareObservedRound(input,result.baseline,samples,result.count);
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
await writeFile(join(out,'ACCURACY.md'),formatAccuracyReport(reports));
