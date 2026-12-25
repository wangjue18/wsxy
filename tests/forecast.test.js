import test from 'node:test';
import assert from 'node:assert/strict';
import { effects,forecast,exampleDraw,narrowTargets } from '../src/tactics/forecast.js';

const unit=(name,tier=2,bonds=['A'])=>({id:name,name,tier,bonds});
const a=unit('甲'),b=unit('乙'),c=unit('丙',1,['B']),d=unit('丁',3);
function context(extra={}) {
  return {level:2,units:[{...a,uid:11}],cards:[a,b,c,d],rosterKnown:true,items:[a,b,c,d],
    slots:{chess:3,item:1},commands:['一','二','三','四'],...extra};
}
test('all ten effects run without reading future outcomes',()=>{
  const ctx=context();
  assert.equal(new Set(effects).size,10);
  for (const name of effects) {
    const value=forecast(name,ctx,11);
    assert.deepEqual(value,forecast(name,{...ctx,options:['未来'],outcome:['未来']},11));
  }
  assert.throws(()=>forecast('未知',ctx,11));
});
test('phone excludes the carrier until fallback and respects the level and stock',()=>{
  assert.deepEqual(forecast('简易通讯机',context(),11).values,['乙']);
  assert.equal(forecast('简易通讯机',context(),11).status,'conditional');
  assert.deepEqual(forecast('简易通讯机',context({cards:[a,{...b,stock:0},d]}),11).values,['甲']);
  assert.equal(forecast('简易通讯机',context({cards:[],rosterKnown:false}),11).status,'missing');
  assert.equal(forecast('简易通讯机',context(),11,true).status,'open');
  assert.deepEqual(forecast('简易通讯机',context({cards:[a,{...b,stock:2}]}),11,true).values,['乙','乙']);
});
test('mimic requires two base copies including bench, ignores depleted stock and excludes elites',()=>{
  const ctx=context({units:[{...a,uid:11},{...a,uid:12},{...a,uid:13,elite:true}],cards:[a,{...b,stock:0},d]});
  assert.deepEqual(forecast('拟态物质',ctx,12).values,['甲']);
  assert.equal(forecast('拟态物质',ctx,12).status,'certain');
  assert.equal(narrowTargets(ctx).filter(m=>m.name==='拟态物质').length,2);
  ctx.units.shift();
  assert.deepEqual(forecast('拟态物质',ctx,12).groups[0].values,['甲','乙']);
  assert.equal(forecast('拟态物质',ctx,999).status,'missing');
});
test('discovery caps at tier six, fills down and deduplicates',()=>{
  const ctx=context({level:6,cards:[unit('六',6),unit('六',6),unit('五',5),unit('四',4),a]});
  assert.deepEqual(forecast('三连发现',ctx).values,['六','五','四']);
  ctx.cards.push(unit('四乙',4));
  assert.deepEqual(forecast('三连发现',ctx).groups.map(g=>g.take),[1,1,1]);
});
test('beacon handles DIY, ties, dead teammates and missing counts',()=>{
  const ctx=context({teammates:[{seat:2,hp:1,counts:{A:2}},{seat:3,hp:2,counts:{A:2}},{seat:4,hp:0,counts:{A:4}}]});
  const v=forecast('信标',ctx,11);
  assert.deepEqual(v.values,['甲','乙']);
  assert.match(v.gift,/2P \/ 3P/);
  ctx.teammates[0].counts={};
  assert.match(forecast('信标',ctx,11).gift,/未知/);
  ctx.units[0].diy=true;
  assert.equal(forecast('信标',ctx,11).status,'blocked');
});
test('personnel record has separate preferred, fallback and equipment slots',()=>{
  const res=forecast('人事部记录',context(),11);
  assert.deepEqual(res.groups.map(g=>g.take),[2,1,1]);
  assert.deepEqual(exampleDraw(res,()=>0),['甲','乙','丙','甲']);
  assert.equal(forecast('人事部记录',context({slots:null}),11).status,'missing');
});
test('dice use the eligible command pool, coupons obey item tier and upgraded limits',()=>{
  assert.deepEqual(exampleDraw(forecast('投机骰子',context()),()=>0),['一','二','三']);
  assert.equal(forecast('投机骰子',context({commands:[]})).status,'missing');
  assert.deepEqual(forecast('一次性促销券',context()).groups[0].values,['甲','乙','丙']);
  const v=forecast('一次性促销券',context({items:Array.from({length:9},(_,i)=>unit(String(i)))}),null,true);
  assert.equal(v.groups[0].take,6);
  assert.match(v.reason,/6 选 2/);
});
test('pager can include self, while the piggy bank exposes an unknown distribution and aliases',()=>{
  assert.deepEqual(forecast('寻呼模块',context(),11).values,['甲','乙']);
  assert.deepEqual(forecast('驼兽储存罐',context()).groups[0].values,['1','2','3','4','5','6']);
  const nums=forecast('驮兽储蓄罐',context(),11,true).groups[0].values;
  assert.equal(nums.length,11); assert.equal(nums[0],'2'); assert.equal(nums.at(-1),'12');
});
test('dispatch uses unsold character slots, accounts for duplicates and excludes reward shops',()=>{
  const ctx=context({shop:[a,a,b].map(x=>({kind:'char',n:x.name})).concat([{kind:'item',n:'卡'},{kind:'char',n:'丁',sold:true}])});
  const value=forecast('紧急调度券',ctx,11,true);
  assert.deepEqual(exampleDraw(value,()=>0),['甲','甲']);
  assert.equal(value.odds[0].chance,1);
  assert.ok(Math.abs(value.odds[1].chance-2/3)<1e-8);
  assert.equal(forecast('紧急调度券',{...ctx,offerOpen:true}).status,'missing');
  assert.equal(forecast('紧急调度券',{...ctx,shop:[]}).status,'blocked');
  assert.equal(forecast('紧急调度券',{...ctx,shop:ctx.shop.slice(0,1)}).status,'conditional');
});

test('partial tier windows show guaranteed inclusions only for known rosters',()=>{
  const ctx=context({cards:[d,a,b,unit('戊')]});
  const result=forecast('三连发现',ctx);
  assert.equal(result.status,'open');
  assert.deepEqual(result.included,['丁']);
  assert.deepEqual(forecast('三连发现',{...ctx,rosterKnown:false}).included,[]);
});

test('dispatch pair weights match unordered physical slots and omit sold cards',()=>{
  const shop=['甲','乙','甲','丙','甲'].map((n,i)=>({kind:'char',n,sold:i===3}));
  const result=forecast('紧急调度券',context({shop}),null,true);
  assert.equal(result.status,'open');
  assert.deepEqual(result.included,['甲']);
  assert.deepEqual(result.pairs.map(p=>[p.values,p.ways,p.total,p.chance]),[
    [['甲','甲'],3,6,.5],[['甲','乙'],3,6,.5]
  ]);
  assert.deepEqual(forecast('紧急调度券',context({shop})).pairs,[]);
});
