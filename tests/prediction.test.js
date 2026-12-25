import test from 'node:test';
import assert from 'node:assert/strict';
import {planChance,targetChance,targetRoutes,optionCoverage,auditPredictions,compareForecast} from '../src/tactics/prediction.js';

const unit=(name,uid,tier=2)=>({id:name,name,uid,bonds:['A'],tier});
const a=unit('甲',1),b=unit('乙',2),c=unit('丙',3),d=unit('丁',4);
const ctx={level:2,rosterKnown:true,units:[a,{...a,uid:5}],cards:[a,b,c,d],items:[],commands:[],
  inventory:[{name:'拟态物质',advanced:false}],shop:['乙','甲','乙'].map(n=>({kind:'char',n}))};
const g=(values,take,repeat=false)=>({values,take,repeat});

test('inverse search prefers deterministic carriers and accounts for duplicate shop slots',()=>{
  const routes=targetRoutes(ctx,'甲');
  assert.equal(routes[0].name,'拟态物质'); assert.equal(routes[0].status,'certain');
  assert.equal(routes[0].held,true);assert.equal(routes.filter(x=>x.name==='拟态物质').length,1);
  assert.equal(routes.find(r=>r.name==='寻呼模块').chance,0.75);
  const dispatch=targetRoutes(ctx,'乙',true).find(r=>r.name==='紧急调度券');
  assert.equal(dispatch.chance,1);assert.equal(dispatch.status,'inclusion');
  assert.equal(targetRoutes(ctx,'乙',true).find(r=>r.name==='简易通讯机').chance,null);
  assert.deepEqual(targetRoutes(ctx,'不存在'),[]);
});
test('tier groups distinguish inclusion of a specific option from a fully known draw',()=>{
  const result={groups:[g(['高'],1),g(['甲','乙','丙','丁'],2)]};
  assert.equal(targetChance(result,'高'),1);
  assert.equal(targetChance(result,'甲'),.5);
  assert.equal(targetChance(result,'未知'),0);
  assert.equal(targetChance({groups:[g(['甲'],0)]},'甲'),0);
});
test('coverage respects group quotas, duplicate slots and optional fallback rather than set membership',()=>{
  const groups=[g(['甲','乙'],1),g(['甲'],1),g(['丙'],0)];
  assert.ok(optionCoverage(groups,['甲','乙']));
  assert.ok(!optionCoverage(groups,['甲','丙']));
  assert.ok(!optionCoverage(groups,['乙','乙']));
  assert.ok(!optionCoverage(groups,['甲']));
  assert.ok(optionCoverage([g(['甲','甲','乙'],2)],['甲','甲']));
  assert.ok(optionCoverage([g(['甲','乙'],2,true)],['甲','甲']));
});
test('unordered exact results preserve multiplicity, missing observations are unknown',()=>{
  const p={status:'conditional',values:['甲','乙']};
  assert.deepEqual(compareForecast(p,['乙','甲']),{kind:'conditional',hit:true});
  assert.equal(compareForecast(p,['甲','甲']).hit,false);
  assert.deepEqual(compareForecast(p,[]),{kind:'unknown'});
  assert.deepEqual(compareForecast({status:'missing'},['甲']),{kind:'unknown'});
});
test('audit counts original pre-use states only and distinguishes unknown, unique and covered',()=>{
  const before={round:5};
  const sample={entry:before,uid:1,effect:'拟态物质'};
  const data=[{...sample,outcome:['甲']},{...sample,outcome:['乙']},{...sample,outcome:[]},
    {...sample,effect:'三连发现',outcome:['甲','乙','丁']},{entry:before}];
  const stats=auditPredictions(data,entry=>{assert.equal(entry,before);assert.equal(entry.outcome,undefined);return ctx;});
  assert.equal(stats.length,2);
  assert.deepEqual(stats[0].certain,{n:2,hit:1});
  assert.equal(stats[0].unknown,1);
  assert.deepEqual(stats[0].misses,[5]);
  assert.deepEqual(stats[1].coverage,{n:1,hit:1});
  assert.deepEqual(stats[1].certain,{n:0,hit:0});
  assert.ok(!JSON.stringify(stats).includes('甲'));
});

test('phase targets use the union of matching slots, separate equipment and skip unknown distributions',()=>{
  const plan={wanted:['甲','乙','甲'],equipment:['丙']};
  const result={status:'open',groups:[g(['甲','甲','乙','丙','丁'],2)]};
  assert.equal(planChance('紧急调度券',result,plan),.9);
  assert.ok(Math.abs(planChance('一次性促销券',result,plan)-.4)<1e-12);
  assert.equal(planChance('人事部记录',result,plan),null);
  assert.equal(planChance('信标',result,null),null);
  assert.equal(planChance('拟态物质',{status:'certain',values:['乙']},plan),1);
});
