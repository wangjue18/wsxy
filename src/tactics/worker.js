import {simulateBoss,supportsBoss} from './boss.js';
import {supportHistory} from './review.js';
import {prepareWaves,battleSnapshot} from './waves.js';
import { readFileSync } from 'node:fs';
import { recordId } from '../core/record.js';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { layout, loadRuntime, makeContext, analyze, verify } from './runtime.js';
import { checkEntry, readFeed } from './feed.js';
import { timeline, describe } from './replay.js';
import { auditPredictions,compareForecast } from './prediction.js';
import { forecast } from './forecast.js';
import { profiles, DEFAULT_PROFILE } from './placement.js';
import { buildEquipmentSources } from './equipment-tracker.js';
import {liveInputKey,liveInfoKey,latestSnapshot,LIVE_SETTLE_MS} from './live-input.js';

const stateDirectory=process.env.WSXY_STATE_DIR||join(homedir(),'.wsxy');
let paths, lastSearch, rows=[], current, runtime, active, timer, fingerprint, notice;
let profile=DEFAULT_PROFILE, allowBench=true, revision=0, selected=0, locks=[];
let targetBonds=[];
let autoTimer=null, latestEntry=null, infoFingerprint=null;
const send = (type, data={})=>{ if (process.connected) process.send({type,revision,...data}); };
const cancel = ()=>{ clearTimeout(autoTimer);autoTimer=null;active?.abort(); active=null; };
const canBattle = entry=>!!entry.snapshot?.board.length;
const runtimes=new Map();

let simulated, replayFile, sourceId, bossReports, bossJob, applied, currentScope, releaseLocks;
async function reviewBoss() {
  if (timer || !replayFile || current.effect || current.entry.round<14 || bossJob) return;
  const controller=bossJob=new AbortController();
  const {round,gameVersion}=current.entry;
  try {
    const reports=bossReports ?? await simulateBoss(paths,replayFile,sourceId,controller.signal);
    if (controller.signal.aborted) return;
    bossReports=reports;
    const fight=reports.find(f=>f.round===round && f.version===gameVersion);
    send('bossReport',fight?{fight}:{message:'缺少完整的首领分组、结算或开局记录'});
  } catch(err) {
    if (!controller.signal.aborted) send('bossReport',{message:err.message});
  } finally {if (bossJob===controller) bossJob=null;}
}
async function simulate(target) {
  cancel();
  lastSearch=null;
  if (!current || !canBattle(current.entry)) return;
  const controller=active=new AbortController(), signal=controller.signal;
  const progress=stats=>{if (!signal.aborted) send('progress',{...stats,profile,targetBonds:[...targetBonds],locked:[...locks]});};
  progress({done:0,limit:profiles[profile].boards,seeds:profiles[profile].seeds});
  try {
    simulated={...battleSnapshot(current.entry,target),support:current.support};
    const result=await analyze(runtime,simulated,{profile,allowBench,locked:locks,targetBonds,signal,progress,onPartial:result=>{
      if(!signal.aborted){result.targetRound=simulated.round;lastSearch=result;send('partial',{result,targetBonds:[...targetBonds]});}
    }});
    if (!signal.aborted) {
      result.targetRound=simulated.round;
      targetBonds=[...(result.targetBonds || [])];
      lastSearch=result;send('result',{result,targetBonds:[...targetBonds]});
    }
  } catch (err) {
    if (!signal.aborted) send('failure',{message:err.message});
  } finally { if (active===controller) active=null; }
}

async function validateWinners({bond,cap}) {
  if (!lastSearch || lastSearch.provisional || active) return send('verifyFailure',{message:'请等待当前搜索结束'});
  const controller=active=new AbortController(), signal=controller.signal;
  try {
    const progress=stats=>{if (!signal.aborted) send('verifying',stats);};
    const report=await verify(runtime,simulated,lastSearch,{bond,cap},signal,progress);
    if (!signal.aborted) send('verified',{report});
  } catch(err) {
    if (!signal.aborted) send('verifyFailure',{message:err.message});
  } finally {if (active===controller) active=null;}
}

async function select(index,{autoRun=true}={}) {
  const row=rows[index];
  const inheritedLocks=releaseLocks && releaseLocks.scope===currentScope ? releaseLocks.ids : [];
  releaseLocks=null;
  if (!row) throw Error('局面不存在');
  applied=null;
  cancel();
  bossJob?.abort(); bossJob=null;
  lastSearch=null; current=null;
  const job=++revision;
  selected=index;
  const entry=checkEntry(row.entry);
  send('loading',{index});
  if (!runtimes.has(entry.gameVersion)) runtimes.set(entry.gameVersion,loadRuntime(paths,entry.gameVersion));
  const rt=await runtimes.get(entry.gameVersion);
  if (revision!==job) return false;
  const ctx=makeContext(rt,entry);
  const {round,seat,gameVersion,options,commandChoices,inventory}=entry;
  const {effect,uid,advanced,outcome}=row;
  runtime=rt;
  const support=supportHistory(entry.support,seat,round);
  current={...row,support};
  locks=inheritedLocks.filter(uid=>entry.snapshot?.board.some(u=>u.uid===uid));
  const board=entry.snapshot?.board.map(({uid,name,charId,x,y,dir})=>({uid,name,charId,x,y,dir})) || [];
  const summons=entry.snapshot?.summons || [];
  const pinned=summons.map(s=>s.ownerUid);
  infoFingerprint=liveInfoKey(entry);
  send('view',{support,autoPending:!autoRun&&canBattle(entry),message:!autoRun&&canBattle(entry)?'局面同步中，稳定后自动推演…':undefined,
    hasReview:!!row.review,bossReady:!timer && !effect && round>=14 && supportsBoss(paths),...prepareWaves(entry,ctx),
    equipmentSources:buildEquipmentSources(runtime.raw,ctx.level,ctx.items),index,round,seat,gameVersion,ctx,effect,uid,advanced,profile,targetBonds:[...targetBonds],
    allowBench,benchSize:entry.snapshot?.bench?.length || 0,locked:[...locks],board,summons,pinned,inventory,
    hasOutcome:!!outcome?.length,offers:options.length?options:commandChoices});
  // Event bookmarks open on the pre-use forecast. Avoid running a battle unless requested there.
  if (autoRun && !effect && canBattle(entry)) await simulate();
  return true;
}

function refreshIntel(entry) {
  if(!current||!runtime)return;
  const key=liveInfoKey(entry);
  if(key===infoFingerprint)return;
  const ctx=makeContext(runtime,entry);
  // Keep the simulation's original entity order for this revision. Fresh UI
  // information must not invalidate the search or an applied reference.
  current={...current,entry:{...entry,snapshot:latestSnapshot(current.entry.snapshot,entry.snapshot)}};
  rows[selected]=current;
  infoFingerprint=key;
  send('intel',{...prepareWaves(entry,ctx),ctx,inventory:entry.inventory,
    offers:entry.options.length?entry.options:entry.commandChoices,
    equipmentSources:buildEquipmentSources(runtime.raw,ctx.level,ctx.items)});
}

function followEntry(session,entry,scope) {
  if(!canBattle(entry)){
    clearFeed('本局缺少完整开局状态（地图、模式、配装、出怪计划），无法推演；请保持监听，下一局开局前已开启时会自动恢复推演');
    return;
  }
  currentScope=scope;latestEntry=entry;
  if(applied?.scope===scope){refreshIntel(entry);return;}
  applied=null;
  const key=liveInputKey(session,entry);
  if(fingerprint===key){refreshIntel(entry);return;}
  fingerprint=key;notice=null;
  const changedAt=Date.now();
  rows=[{entry}];
  select(0,{autoRun:false}).then(ready=>{
    if(!ready||fingerprint!==key)return;
    refreshIntel(latestEntry);
    if(!canBattle(current.entry))return;
    const job=revision;
    autoTimer=setTimeout(()=>{
      autoTimer=null;
      if(revision===job&&fingerprint===key&&!applied)void simulate();
    },Math.max(0,changedAt+LIVE_SETTLE_MS-Date.now()));
  }).catch(err=>{if(fingerprint===key)clearFeed(err.message);});
}

function clearFeed(message) {
  if (notice===message) return;
  notice=message;
  cancel();
  if(applied)send('released');
  revision++;
  applied=null;currentScope=null;releaseLocks=null;lastSearch=null; current=null; rows=[]; fingerprint=null;
  latestEntry=null;infoFingerprint=null;
  send('waiting',{message});
}
const teammateFile=join(stateDirectory,'overlay-teammate.json');
function readTeammate() {
  try {
    const data=JSON.parse(readFileSync(teammateFile,'utf8'));
    if (data?.schema!=='wsxy.overlay-teammate/1' || !Number.isFinite(data.at) || Date.now()-data.at>3500 || !data.snapshot) return null;
    return data.snapshot;
  } catch { return null; }
}
function teammateEntry(snapshot) {
  return {
    schema:'wsxy.tactics/1', viewingTeammate:true, round:snapshot.round, seat:snapshot.seat,
    gameVersion:snapshot.gameVersion, modeId:snapshot.modeId, mapId:snapshot.mapId,
    term:snapshot.shopLevel, gold:snapshot.funds, snapshot:{...snapshot,actualBattle:null},
    visible:[...snapshot.board,...snapshot.bench].slice(0,80).map(u=>({uid:u.uid,name:u.name,onBoard:snapshot.board.includes(u)})),
    stock:[],waves:[],shop:[],offerOpen:false,options:[],commandChoices:[],inventory:[],support:[],teammates:[],
  };
}
function poll() {
  const teammate=readTeammate();
  if (teammate) {
    const entry=teammateEntry(teammate);
    followEntry('teammate',entry,JSON.stringify(['teammate',entry.round,entry.seat,entry.mapId,entry.gameVersion]));
    return;
  }
  try {
    const {session,entry}=readFeed(join(stateDirectory,'current.json'));
    if (!entry) return clearFeed('等待本席进入休整期');
    const scope=JSON.stringify([session,entry.round,entry.seat,entry.mapId,entry.gameVersion]);
    followEntry(session,entry,scope);
  } catch (err) {
    clearFeed(err.code==='ENOENT'?'等待内置 Arknights Live 导出局面，请先在「模块管理」启动内置程序':err.message);
  }
}
async function handle(msg) {
  if (msg.type==='open') {
    paths=layout(msg.location);
    if (msg.follow) {
      poll();
      timer=setInterval(poll,500);
      return;
    }
    replayFile=msg.file;
    sourceId=recordId('arknights-live',readFileSync(msg.file,'utf8'));
    rows=timeline(paths,msg.file);
    const best=rows.findIndex(row=>!row.effect && canBattle(row.entry));
    send('index',{sourceId,items:describe(rows),index:Math.max(0,best)});
    return select(Math.max(0,best));
  }
  if (msg.type==='select' && !timer && Number.isInteger(msg.index)) return select(msg.index);
  if (!current || revision!==msg.revision) {
    if(['apply','release'].includes(msg.type))send('applyRejected',{requestId:msg.requestId});
    return;
  }
  if (msg.type==='review' && !timer && current.review) return send('settled',{review:current.review});
  if (msg.type==='boss') return reviewBoss();
  if (msg.type==='stopBoss') {bossJob?.abort();bossJob=null;return send('bossReport',{message:'已取消'});}
  if (msg.type==='reveal' && current.outcome?.length) {
    const prediction=forecast(current.effect,makeContext(runtime,current.entry),current.uid,!!current.advanced);
    send('observed',{values:current.outcome,prediction,comparison:compareForecast(prediction,current.outcome)});
  }
  if (msg.type==='audit' && !timer) {
    const report=auditPredictions(rows,entry=>entry.gameVersion===runtime.version && entry.seat===current.entry.seat
      ? makeContext(runtime,checkEntry(entry)) : null);
    send('audit',{report});
  }
  if(msg.type==='apply'){
    if(!lastSearch||lastSearch.simulationOnly){send('applyRejected',{requestId:msg.requestId});return;}
    const {rankLayouts}=await import('./placement.js');
    const ranked=rankLayouts(lastSearch.scores,{bonds:lastSearch.targetBonds||[]});
    const {boardSignature}=await import('./overlay-live.js');
    const score=msg.layoutSignature
      ? lastSearch.scores.find(score=>boardSignature(score.board)===msg.layoutSignature)
      : msg.plan==='alternative'?ranked.alternative:ranked[msg.plan];
    if(!score){send('applyRejected',{requestId:msg.requestId});return;}
    cancel();
    applied={scope:currentScope,plan:msg.plan};
    send('applied',{plan:msg.plan,score,requestId:msg.requestId});
    return;
  }
  if(msg.type==='release'){
    applied=null;fingerprint=null;send('released',{requestId:msg.requestId});
    if(timer){releaseLocks={scope:currentScope,ids:[...locks]};return poll();}
    return simulate();
  }
  if (msg.type==='verify') return validateWinners(msg);
  if (msg.type==='cancel') { cancel(); send('stopped'); }
  if (msg.type==='run' && Object.hasOwn(profiles,msg.profile)) {
    const wasApplied=!!applied;applied=null;
    profile=msg.profile;
    if (typeof msg.allowBench==='boolean') allowBench=msg.allowBench;
    if (Array.isArray(msg.bonds)) targetBonds=[...new Set(msg.bonds.filter(id=>typeof id==='string' && id))];
    const ids=new Set(current.entry.snapshot?.board.map(u=>u.uid));
    locks=msg.locked.filter(uid=>ids.has(uid));
    if(wasApplied&&timer){releaseLocks={scope:currentScope,ids:[...locks]};fingerprint=null;return poll();}
    return simulate(msg.target);
  }
}
process.on('message',msg=>handle(msg).catch(err=>send('error',{message:err.message})));
process.on('disconnect',()=>{
  cancel();
  if (!bossJob) process.exit(0);
  bossJob.abort();
  setTimeout(()=>process.exit(0),1000);
});
