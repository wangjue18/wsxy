import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,rmSync,writeFileSync,readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { capture } from '../src/tactics/snapshot.cjs';
import { readFeed,checkEntry } from '../src/tactics/feed.js';
import { revealed } from '../src/tactics/replay.js';
import { Session } from '../src/desktop/session.js';

function fake() {
  return {current:{mySeat:1,phase:'prep',round:5,gameVersion:'V3_1_1',modeId:'m',mapId:'map',
    term:3,gold:4,board:[{id:3,n:'甲',c:7,profile:'PRIVATE'}],bench:[],players:[],beq:[],shop:[],profile:'PRIVATE'},
    getPlayerLoadouts(){return [{chessId:'unit',charId:'x',bondList:['A'],account:'PRIVATE'}];},
    buildSimSnapshot(){return null;}};
}
function temp(t) {
  const dir=mkdtempSync(join(tmpdir(),'wsyx-feed-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('preparation capture excludes profiles, other seats, battle phases, missing identity and future data',()=>{
  const engine=fake();
  const e=checkEntry(capture(engine));
  assert.ok(!JSON.stringify(e).includes('PRIVATE'));
  assert.throws(()=>checkEntry({...e,snapshot:{isFutureWave:true}}));
  assert.throws(()=>checkEntry({...e,seat:0}));
  for (const invalid of [{mySeat:null},{viewingSeat:2},{phase:'battle'}]) {
    assert.equal(capture({...engine,current:{...engine.current,...invalid}}),null);
  }
});
test('exporter writes an opt-in local view and consumer refuses stale or malformed data',t=>{
  const dir=temp(t);
  const program="const exp=require("+JSON.stringify(resolve('src/tactics/exporter.cjs'))+"); exp.publish(("+fake.toString()+")());";
  execFileSync(process.execPath,['-e',program],{env:{...process.env,HOME:dir,USERPROFILE:dir}});
  const file=join(dir,'.wsyx','current.json');
  const {at,session}=JSON.parse(readFileSync(file));
  assert.equal(readFeed(file,at).entry.visible[0].name,'甲');
  assert.throws(()=>readFeed(file,at+5001),/过期/);
  assert.throws(()=>readFeed(file,at-3000),/过期/);
  writeFileSync(file,JSON.stringify({schema:'wsyx.feed/1',at,session,entry:null}));
  assert.equal(readFeed(file,at).entry,null);
  writeFileSync(file,'bad input');
  assert.throws(()=>readFeed(file,at));
});
test('bridge installer is idempotent and reversible with CRLF and refuses unsupported versions',t=>{
  const dir=temp(t);
  mkdirSync(join(dir,'src','main'),{recursive:true});
  const target=join(dir,'src','main','main.ts');
  const original='function broadcastLive() {\r\n  liveStream.settle();\r\n}\r\n';
  writeFileSync(target,original);
  const pkg={name:'arknights-live',version:'0.3.1',main:'dist/main/main.js'};
  writeFileSync(join(dir,'package.json'),JSON.stringify(pkg));
  const run=arg=>execFileSync(process.execPath,['tools/bridge.mjs',dir,arg],{stdio:'pipe'});
  run('install');run('install');
  assert.equal(readFileSync(target,'utf8').split('.publish(').length,2);
  run('remove');assert.equal(readFileSync(target,'utf8'),original);
  writeFileSync(join(dir,'package.json'),JSON.stringify({...pkg,version:'0.4'}));
  assert.throws(()=>run('install'));
  assert.equal(readFileSync(target,'utf8'),original);
});
test('observations require a local same-round change and valid range',()=>{
  const entry=capture(fake()), event={entry,effect:'驮兽储蓄罐'};
  assert.deepEqual(revealed(event,{...entry,gold:7}),['3']);
  for (const patch of [{seat:2,gold:7},{round:6,gold:7},{gold:null},{gold:15}]) {
    assert.deepEqual(revealed(event,{...entry,...patch}),[]);
  }
  const after={...entry,options:['新选择'],visible:[...entry.visible,{name:'乙',uid:4}]};
  assert.deepEqual(revealed({...event,effect:'三连发现'},after),['新选择']);
  assert.deepEqual(revealed({...event,effect:'拟态物质'},after),['乙']);
});
test('session rejects unsupported sources and commands before forking',async t=>{
  const session=new Session(()=>{});
  const dir=temp(t);
  await assert.rejects(session.open('',null,true));
  await assert.rejects(session.open(dir,dir,false));
  assert.throws(()=>session.command('select',{index:-1}));
});

test('current boss and equipped counters are available without a full plan, stale bosses are ignored',()=>{
  const engine=fake();
  Object.assign(engine.current,{round:14,boss:{round:14,name:'假想敌：鳍',profile:'PRIVATE'},
    bench:[{id:4,n:'乙',c:8,eqn:['不退者卫护系统']}]});
  const e=checkEntry(capture(engine));
  assert.equal(e.waves[0].boss,'假想敌：鳍');
  assert.deepEqual(e.visible.map(u=>u.onBoard),[true,false]);
  assert.deepEqual(e.visible[1].gear,['不退者卫护系统']);
  assert.ok(!JSON.stringify(e).includes('PRIVATE'));
  assert.throws(()=>checkEntry({...e,visible:[{gear:'错误'}]}),/装备/);
  engine.current.round=15;
  assert.deepEqual(capture(engine).waves,[]);
});
