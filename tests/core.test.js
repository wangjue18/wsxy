import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registry} from '../src/plugins/index.js';
import {Registry} from '../src/core/registry.js';
import {Store} from '../src/core/store.js';

const live=[{type:'header',schema:1,createdAt:'2026-12-25T00:00:00Z',app:'arknights-live/0.1',seat:1,source:'private-path'}, {type:'frame',t:100,dir:'s2c',msg:1,data:'SECRET'}, {type:'frame',t:2100,dir:'s2c',msg:2,data:'SECRET'}, {type:'end',t:2100}].map(x=>JSON.stringify(x)).join('\n');
const dps={schema_version:1,battle_id:'synthetic',duration:10,recorded_at:'2026-12-25T00:00:00Z',metadata:{stage_id:'test',outcome:'victory'},statistics:{session:'synthetic',adapter_session:'synthetic',game_time:10,ended:true,rows:{a:{name:'A',damage:100,healing:0,coverage_start:0,counter_snapshot_complete:true},b:{name:'B',damage:500,coverage_start:5,counter_snapshot_complete:false}}}};
const sh={id:'sample',time:'2026-12-25T00:00:00Z',local:{mode:{name:'单人'},rounds:[{round:1,startMoney:10}],lastRound:2},skland:null};
test('all sources registered, duplicate and unknown rejected',()=>{assert.equal(registry.list().length,3);assert.throws(()=>registry.get('missing'));const r=new Registry();r.register(registry.get('ark-dps'));assert.throws(()=>r.register(registry.get('ark-dps')))});
test('live imports summary; excludes payload and source path',()=>{const [r]=registry.import('arknights-live',live);assert.equal(r.duration,2);assert.equal(r.metrics.frames,2);assert.ok(!JSON.stringify(r).includes('SECRET'));assert.ok(!JSON.stringify(r).includes('private-path'));assert.throws(()=>registry.import('arknights-live','{}'))});
test('unknown DPS differs from zero; complete sample has computed full duration rate',()=>{const [r]=registry.import('ark-dps',JSON.stringify(dps));assert.equal(r.rows[0].dps,10);assert.equal(r.rows[0].hps,0);assert.equal(r.rows[1].dps,null);assert.equal(r.rows[1].healing,null);assert.throws(()=>registry.import('ark-dps',JSON.stringify({...dps,duration:11})))});
test('stronghold history import retains rounds, not inferred outcome',()=>{const [r]=registry.import('stronghold-assistant',JSON.stringify([sh]));assert.equal(r.metrics.round,2);assert.equal(r.rounds[0].startMoney,10);assert.equal(r.outcome,null);assert.throws(()=>registry.import('stronghold-assistant','[]'))});
test('persistent import dedup and explicit association with no automatic metric totals',async()=>{const dir=await mkdtemp(join(tmpdir(),'wsxy-'));try{const s=new Store(dir), a=registry.import('arknights-live',live), b=registry.import('ark-dps',JSON.stringify(dps));await Promise.all([s.add(a),s.add(b)]);assert.deepEqual(await s.add(a),{added:0,duplicates:1});const id=await s.group([a[0].id,b[0].id],'sample');assert.equal((await new Store(dir).read()).groups[id].method,'manual');await assert.rejects(s.group([a[0].id,b[0].id],'duplicate'));await s.ungroup(id);assert.equal((await s.read()).records.length,2)}finally{await rm(dir,{recursive:true,force:true})}});
