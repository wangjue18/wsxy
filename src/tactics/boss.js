import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {join,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {recordId} from '../core/record.js';

export const bossScript=paths=>join(paths.root,'scripts','validate-boss-sim.mjs');
export const supportsBoss=paths=>existsSync(bossScript(paths)) && existsSync(join(paths.root,'dist','engine','record.js'));

export function bossFightSummary(f) {
  return {round:f.round,version:f.gameVersion,name:f.bossName,real:f.fightDurWallSec,
    simulated:f.successfulKillWallSec??(f.killRatePct===100?f.simKillWallSec:null),
    end:f.simKillWallSec,rate:f.killRatePct,caps:f.hitCapsT,
    players:Object.values(f.modeT.seats).map(p=>({seat:p.seat,damage:p.simAtTRealMean,
      actualDamage:Number.isFinite(p.real?.total)?p.real.total:null,source:p.real?.source??null}))};
}

export async function simulateBoss(paths,file,sourceId,signal) {
  if (!supportsBoss(paths)) throw Error('需要含首领评测脚本和 dist/engine 的 Live 源码目录');
  async function check() {
    const info=await stat(file);
    if (!info.isFile() || info.size>64*1024*1024 || recordId('arknights-live',await readFile(file,'utf8'))!==sourceId)
      throw Error('回放文件已变化，请重新打开');
  }
  await check();
  const dir=await mkdtemp(join(tmpdir(),'wsyx-boss-'));
  try {
    const out=join(dir,'report.json');
    // The records argument accepts one file. Never scan the user's records directory.
    await promisify(execFile)(process.execPath,[bossScript(paths),'--records',file,'--seeds','3','--out',out],
      {signal,timeout:180000,windowsHide:true,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}})
      .catch(()=>{throw Error('首领推演中断或超时，请检查 Live 源码构建和回放完整性');});
    await check();
    const report=JSON.parse(await readFile(out,'utf8'));
    return report.fightReports.filter(f=>f.file===basename(file) && f.has300 && !f.simErrorsT)
      .map(bossFightSummary);
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
}
