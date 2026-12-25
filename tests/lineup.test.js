import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {registry} from '../src/plugins/index.js';
import {Store} from '../src/core/store.js';
import {normalizePlan,planAt,references} from '../src/core/lineup.js';

const unit=name=>({name});
const raw={name:'晚成',members:[unit('辛')],note:'sensitive',upgrades:[{round:3,level:3}],
  stages:[{name:'过渡',fromRound:2,toRound:4,equipment:['通用'],members:[{name:'甲',elite:true},
    {name:'乙',key:true,equipment:[{name:'核心',priority:true}]},unit('丙')],
    groups:[{need:1,members:[unit('丁'),unit('戊')]}]}]};
const ctx={level:2,rosterKnown:true,cards:['甲','乙','丁','戊','辛'].map(unit),units:[unit('甲')],
  shop:[{i:0,kind:'char',n:'乙'},{i:1,kind:'item',n:'核心'},{i:2,kind:'char',n:'戊',sold:true}]};
const plan=normalizePlan(raw);
test('stage boundaries, elite targets, available choices, desired slots and upgrades',()=>{
  for (const r of [2,3,4]) {
    const p=planAt(plan,r,ctx);
    assert.equal(p.phase,'过渡');
    assert.deepEqual(p.wanted,['乙','丁','戊','甲']);
    assert.deepEqual(p.promote,['甲']);assert.deepEqual(p.banned,['丙']);
    assert.deepEqual(p.equipment,['核心','通用']);assert.deepEqual(p.offers.map(x=>x.i),[0,1]);
    assert.equal(p.upgrade,r===2?null:3);
  }
  assert.deepEqual(planAt(plan,5,ctx).wanted,['辛']);
  const p=planAt(plan,3,{...ctx,units:[{name:'甲',elite:true},unit('戊')],offerOpen:true});
  assert.deepEqual(p.wanted,['乙']);assert.equal(p.groups[0].left,0);assert.deepEqual(p.offers,[]);
});
test('ambiguous stages or groups do not silently create an invalid plan',()=>{
  assert.equal(normalizePlan({...raw,stages:raw.stages.concat(raw.stages)}),null);
  assert.equal(normalizePlan({...raw,groups:[{need:2,members:[unit('A'),unit('B')]}]}),null);
  assert.ok(!JSON.stringify(plan).includes('sensitive'));
});
test('manual references require an exact Live record, ambiguity and unlinked DPS never auto-match',()=>{
  const records=[{pluginId:'arknights-live',id:'a'},{pluginId:'stronghold-assistant',id:'b',plan},
    {pluginId:'ark-dps',id:'c'},{pluginId:'ark-dps',id:'d'},{pluginId:'stronghold-assistant',id:'e',plan}];
  const state={records,groups:{g:{ids:['a','b','c'],method:'manual'}}};
  assert.equal(references(state,'a').suggested,'b');
  assert.deepEqual(references(state,'a').battles.map(r=>r.id),['c']);
  for (const id of ['c','z',null]) assert.deepEqual(references(state,id).battles,[]);
  state.groups.g.ids.push('e');
  assert.equal(references(state,'a').suggested,'');
});
test('reimport enriches legacy summary without changing record, group or original date',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wsyx-lineup-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=new Store(dir);
  const [record]=registry.import('stronghold-assistant',JSON.stringify({
    time:'2026-12-01T00:00:00Z',id:'x',local:{lineup:raw},skland:null}));
  await store.add([{...record,importedAt:'old',plan:null},{id:'other'}]);
  const id=await store.group([record.id,'other'],'group');
  assert.equal((await store.add([record])).updated,1);
  const state=await store.read();
  assert.equal(state.records[0].importedAt,'old');assert.deepEqual(state.records[0].plan,plan);
  assert.equal(state.groups[id].ids[0],record.id);
  assert.equal((await store.add([record])).duplicates,1);
});
