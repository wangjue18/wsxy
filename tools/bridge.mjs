// Opt-in development adapter for the Live source tree. Never edits a game or a packaged app.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const [dir,mode='install']=process.argv.slice(2);
if (!dir || !['install','remove'].includes(mode)) throw Error('用法 node tools/bridge.mjs <Live 源码目录> [install|remove]');
const root=resolve(dir);
const pkg=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
if (pkg.name!=='arknights-live' || pkg.version!=='0.3.1' || pkg.main!=='dist/main/main.js') {
  throw Error('只支持 Arknights Live 0.3.1 开发目录');
}
const file=join(root,'src','main','main.ts');
const text=readFileSync(file,'utf8');
const eol=text.includes('\r\n')?'\r\n':'\n';
const anchor='  liveStream.settle();';
const start='  // WSXY optional preparation export';
const end='  // WSXY export end';
const lines=text.split(eol);
if (lines.filter(line=>line===anchor).length!==1) throw Error('无法确认导出位置，未修改文件');
const i=lines.indexOf(anchor)+1;
const exporter=fileURLToPath(new URL('../src/tactics/exporter.cjs',import.meta.url));
const rel=relative(join(root,'dist','main'),exporter);
const entry=(isAbsolute(rel)?rel:'./'+rel).replaceAll('\\','/');
const call="  if (process.env.WSXY_EXPORT === '1') {";
const hook=[start,call,'    try { require('+JSON.stringify(entry)+').publish(live ? engine : null); }',
  '    catch { process.env.WSXY_EXPORT = "0"; console.warn("WSXY exporter unavailable"); }','  }',end];
if (lines.includes(start) || lines.includes(end)) {
  if (lines.slice(i,i+hook.length).join(eol)!==hook.join(eol)) throw Error('存在不同的导出设置，未修改文件');
  lines.splice(i,hook.length);
}
if (mode==='install') lines.splice(i,0,...hook);
const next=lines.join(eol);
if (next!==text) writeFileSync(file,next);
console.log(mode==='install'?'已接入源码。设置 WSXY_EXPORT=1 后重新构建并启动 Live。':'已移除接入。请重新构建 Live。');
