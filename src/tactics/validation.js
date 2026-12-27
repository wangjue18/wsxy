// Offline observations only. Never feed this module's output into a prediction.
import {capture} from './snapshot.cjs';
import {replayEngine} from './runtime.js';

const count=n=>Number.isSafeInteger(n)&&n>=0;
const layersOf=rows=>Object.fromEntries((rows||[]).filter(b=>Number.isFinite(b.stackCount))
  .map(b=>[b.id,b.stackCount]));

export function snapshotAlignment(before,atStart) {
  if(!atStart)return {status:'unavailable',fields:[]};
  const canonical=value=>value&&typeof value==='object'&&!Array.isArray(value)
    ?Object.fromEntries(Object.entries(value).sort().map(([k,v])=>[k,canonical(v)]))
    :Array.isArray(value)?value.map(canonical):value;
  const key=value=>JSON.stringify(Array.isArray(value)
    ?value.map(row=>JSON.stringify(canonical(row))).sort():canonical(value));
  const fields=['board','bench','summons','waveActions','enemyEffects','cmdUses','roundStats']
    .filter(field=>key(before[field])!==key(atStart[field]));
  return {status:fields.length?'changed':'matched',fields};
}

export function assistanceObservation(assistance,seat) {
  if(!assistance||assistance.status!=='settled'||!assistance.hasSettlement)return null;
  const p=assistance.players.find(p=>p.seat===seat);
  if(!p||![p.leaks,p.caught,p.finalLeaks,p.timeoutLeaks].every(count))return null;
  return {leaks:p.leaks,saved:p.caught,final:p.finalLeaks,timeout:p.timeoutLeaks,
    conserved:p.leaks===p.caught+p.finalLeaks+p.timeoutLeaks,
    defended:assistance.defenders?.find(p=>p.seat===seat)?.caught??null};
}

export function observedLayers(snapshot,end,start=Object.fromEntries(snapshot.bonds.map(b=>[b.id,b.layers]))) {
  if(!end||!Object.keys(end).length)return {status:'missing',byBond:{},missing:[]};
  const byBond={},missing=[],introduced=[];
  for(const [id,n]of Object.entries(end)) {
    if(!Object.hasOwn(start,id)){introduced.push(id);continue;}
    byBond[id]=n-start[id];
  }
  for(const id of Object.keys(start))if(!Object.hasOwn(end,id))missing.push(id);
  return {status:introduced.length||missing.length?'partial':'observed',byBond,missing,introduced,
    positive:Object.values(byBond).reduce((n,x)=>n+Math.max(0,x),0)};
}

export function collectRoundValidation(engine,frames,captureView=capture) {
  const prep=new Map(),rounds=new Map(),ends=new Map(),actuals=new Map();
  let previousPhase,previousRound;
  for(const frame of frames) {
    const steps=engine.push(frame),s=engine.current;
    for(const step of steps)if(step.kind==='result'&&step.state?.battle) {
      const b=step.state.battle;
      if([b.kills,b.leaks,b.loss].every(count))actuals.set(step.state.round,{...b});
    }
    if(s.phase==='prep') {
      if((previousPhase!=='prep'||previousRound!==s.round)&&s.round>1&&!ends.has(s.round-1))
        ends.set(s.round-1,layersOf(s.covenants));
      const entry=captureView(engine);
      if(entry?.snapshot)prep.set(s.round,{entry:structuredClone(entry),startLayers:layersOf(s.covenants)});
    }
    if(s.phase==='battle'&&previousPhase==='prep'&&previousRound===s.round) {
      const prepared=prep.get(s.round);
      if(prepared)rounds.set(s.round,{...prepared,
        inputAlignment:snapshotAlignment(prepared.entry.snapshot,engine.buildSimSnapshot?.())});
    }
    previousPhase=s.phase;previousRound=s.round;
  }
  return [...rounds].map(([round,{entry,startLayers,inputAlignment}])=>({entry,inputAlignment,
    actual:actuals.get(round)??null,
    layers:observedLayers(entry.snapshot,ends.get(round),startLayers),
    assistance:assistanceObservation(engine.current.assistances?.find(a=>a.round===round),entry.seat),
  }));
}

export function replayValidationInputs(paths,file) {
  const {engine,frames}=replayEngine(paths,file);
  if(frames.length>150000)throw Error('回放过长，请选择单局文件');
  return collectRoundValidation(engine,frames);
}

export function compareObservedRound(input,score,runs,scheduledCount=null) {
  const actual=input.actual;
  const leakSamples=runs.map(r=>r.leaks),layerSamples=runs.map(r=>Object.values(r.gains).reduce((a,b)=>a+b,0));
  const byBond=Object.fromEntries(Object.entries(input.layers.byBond).map(([id,observed])=>{
    const samples=runs.map(r=>r.gains[id]||0);
    return [id,{observed,predicted:score.byBond[id]||0,min:Math.min(...samples),max:Math.max(...samples)}];
  }));
  return {round:input.entry.round,seat:input.entry.seat,board:input.entry.snapshot.board.length,
    bench:input.entry.snapshot.bench.length,seeds:runs.length,actual,inputAlignment:input.inputAlignment,
    predicted:{leaks:score.leaks,minLeaks:Math.min(...leakSamples),maxLeaks:Math.max(...leakSamples),
      timeoutRate:score.timeoutRate||0,scheduledCount,leakedEnemies:score.leakedEnemies||{},
      layers:score.layers,minLayers:Math.min(...layerSamples),maxLayers:Math.max(...layerSamples)},
    observedCountDifference:actual&&Number.isInteger(scheduledCount)?scheduledCount-actual.kills-actual.leaks:null,
    leakError:actual?score.leaks-actual.leaks:null,
    actualLeaksInSampleRange:actual?actual.leaks>=Math.min(...leakSamples)&&actual.leaks<=Math.max(...leakSamples):null,
    layers:{...input.layers,byBond},assistance:input.assistance};
}
