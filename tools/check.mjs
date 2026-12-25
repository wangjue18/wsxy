import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
for (const dir of ['src','tests','tools']) {
  for (const path of readdirSync(dir,{recursive:true}).filter(f=>/\.[cm]?js$/.test(f))) {
    const r=spawnSync(process.execPath,['--check',join(dir,path)],{stdio:'inherit'});
    if (r.status!==0) process.exit(1);
  }
}
