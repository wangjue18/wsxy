import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareWaves,battleSnapshot} from '../src/tactics/waves.js';
const entry={round:4,visible:[{name:'甲',gear:['不退者力场']}],inventory:[],shop:[{n:'承曦格雷伊',i:2}],
  snapshot:{currentRound:4,round:4,cmdUses:[1],bounties:[2]},waves:[
    ...[2,6,9].map(round=>({round,type:'TIMES',actions:[{id:'a'}]})),
    {round:14,boss:'矩兽'},{round:15,boss:'假想敌：鳍'}]};
test('future threats group rounds and check shop and equipment against current state',()=>{
  const {tips}=prepareWaves(entry);
  assert.deepEqual(tips[0].rounds,[6,9]);
  assert.match(tips[0].choices[0],/承曦格雷伊.*第 3 格/);
  assert.match(tips[1].choices[0],/已装备于甲/);
  assert.match(tips[2].warnings.join(),/自动合成.*不能靠分给不同干员规避/);
  assert.doesNotMatch(tips[2].choices.join(),/不退者之盾/,'已有力场时不能推荐再拿盾，否则会自动合成卫护系统');
  assert.deepEqual(prepareWaves({}).tips,[]);
});
test('future preview clears transient effects, refuses past, boss and missing waves',()=>{
  const s=battleSnapshot(entry,6);
  assert.equal(s.round,6);assert.equal(s.currentRound,4);
  assert.deepEqual(s.cmdUses,[]);assert.deepEqual(s.bounties,[]);
  assert.deepEqual(entry.snapshot.cmdUses,[1]);
  for(const r of [2,7,14,15]) assert.throws(()=>battleSnapshot(entry,r));
});

test('a pending 鳍 vetoes the combined item across both boss rounds and warns about induction',()=>{
  const waves=[{round:14,boss:'假想敌：胄'},{round:15,boss:'假想敌：鳍'}];
  const visible=[{name:'甲',gear:['不退者卫护系统']},{name:'圣聆初雪'}];
  const {tips}=prepareWaves({...entry,visible,waves});
  assert.ok(tips.every(t=>!t.choices.join().includes('卫护系统')));
  const fin=tips[1];
  assert.match(fin.choices[0],/不退者之盾/);
  assert.match(fin.warnings.join(),/甲已带卫护系统/);
  assert.match(fin.warnings.join(),/圣聆初雪/);
  assert.match(fin.warnings.join(),/阻挡.*开盾/);
  assert.match(fin.warnings.join(),/自动合成.*分给不同干员/);
  const now=prepareWaves({...entry,waves,round:15,inventory:[{name:'不退者卫护系统'}]});
  assert.match(now.tips[0].warnings.join(),/背包已有/);
});

test('a past 鳍 no longer restricts 胄 and a future one also affects 矩兽',()=>{
  const {tips}=prepareWaves({...entry,round:15,waves:[{round:14,boss:'假想敌：鳍'},{round:15,boss:'假想敌：胄'}]});
  assert.equal(tips.length,1);
  assert.match(tips[0].choices.join(),/卫护系统/);
  assert.doesNotMatch(prepareWaves(entry).tips.flatMap(t=>t.choices).join(),/卫护系统/);
});

test('matching the actual enemy keeps different hit-count counters on their own rounds',()=>{
  const wave=(round,name)=>({round,type:'TIMES',enemies:[{name}]});
  const waves=[wave(5,'深池逐火战士'),wave(2,'假想敌：再生'),wave(4,'假想敌：再生'),wave(8,'深池逐火护卫')];
  const {tips:[tip]}=prepareWaves({...entry,waves});
  assert.deepEqual(tip.rounds,[4,5,8]);
  assert.deepEqual(tip.notes.find(n=>n.text.includes('不可阻挡')).rounds,[4]);
  assert.deepEqual(tip.notes.find(n=>n.text.includes('余烬')).rounds,[5,8]);
  assert.deepEqual(prepareWaves({...entry,round:9,waves}).tips,[]);
});

test('shop highlights use earliest need, exclude reward slots, held units and known absences',()=>{
  const wave={round:5,type:'FLY'};
  const e={...entry,waves:[{...wave,round:8},wave],shop:[{i:3,n:'空弦',kind:'char'}]};
  const ctx={level:1,rosterKnown:true,cards:[{name:'空弦',tier:3}]};
  const {shopTargets,tips}=prepareWaves(e,ctx);
  assert.deepEqual(shopTargets,[{name:'空弦',slot:4,round:5}]);
  assert.doesNotMatch(tips[0].choices.join(),/灰喉/);
  for (const patch of [{offerOpen:true},{shop:[{...e.shop[0],sold:true}]},{visible:[{name:'空弦',onBoard:false}]}])
    assert.deepEqual(prepareWaves({...e,...patch},ctx).shopTargets,[]);
  assert.match(prepareWaves({...e,shop:[]},ctx).tips[0].choices.join(),/3 本/);
  assert.match(prepareWaves({...e,visible:[{name:'灰喉',onBoard:false}]},ctx).tips[0].choices.join(),/灰喉.*备战席/);
});

test('only named threats trigger gear checks and special waves can carry specific tips',()=>{
  const visible=[{name:'甲',gear:['虹彩活血饮料']},{name:'乙',gear:['雪祀之衣']}];
  const waves=[{round:5,type:'DOT',enemies:[{name:'逐腐兽'}]},
    {round:6,type:'DOT',enemies:[{name:'假想敌：蚀裂'}]},
    {round:7,type:'SPECIAL',enemies:[{name:'重装五十夫长'}]},
    {round:8,label:'隐匿',enemies:[{name:'假想敌：影役'}]}];
  const snapshot={bonds:[{id:'arcaneShip',count:3,active:true}]};
  const {tips}=prepareWaves({...entry,visible,waves,snapshot});
  assert.deepEqual(tips[0].notes.find(n=>n.text.includes('甲携带')).rounds,[5]);
  assert.deepEqual(tips[0].notes.find(n=>n.text.includes('毒雾')).rounds,[6]);
  assert.match(tips[1].notes[0].choices.join(),/卡达/);
  assert.ok(tips[2].notes.some(n=>n.text.includes('乙携带')));
  assert.ok(tips[2].notes.some(n=>n.text.includes('已达三奥术')));
  assert.deepEqual(prepareWaves({...entry,waves:[{round:5,type:'SPECIAL'}]}).tips,[]);
});

test('hidden boss effects and fin warnings stay scoped to the relevant encounter',()=>{
  const {tips}=prepareWaves({...entry,waves:[{round:14,boss:'假想敌：械'},{round:15,boss:'假想敌: 鳍'}]});
  assert.equal(tips[0].notes.length,0);
  assert.match(tips[1].notes[0].text,/传导/);
  assert.ok(tips[1].warnings.length);
  assert.doesNotMatch(tips[1].choices.join(),/卫护系统/);
});

test('fin counters identify the conflicting item owner and only suggest a safe copy',()=>{
  const waves=[{round:14,boss:'假想敌：鳍'}];
  const visible=[{uid:7,name:'角峰',onBoard:true,gear:['不退者卫护系统']},{uid:9,name:'甲',gear:['不退者力场']}];
  const [first]=prepareWaves({...entry,waves,visible}).tips;
  assert.doesNotMatch(first.choices.join(),/角峰/);
  assert.match(first.warnings.join(),/甲已带力场/);
  assert.match(first.warnings.join(),/分给其他干员也一样会合成/);
  assert.doesNotMatch(first.choices.join(),/不退者之盾/,'已有力场时不给盾的获取建议');
  const [second]=prepareWaves({...entry,waves,visible:[...visible,{uid:8,name:'角峰',onBoard:false}]}).tips;
  assert.match(second.warnings.join(),/角峰 #7已带卫护系统/);
  assert.match(second.choices.join(),/角峰 #8.*备战席/);
  assert.doesNotMatch(second.choices.join(),/#7/);
});

test('auto-fused shield and field are never recommended as split carrying',()=>{
  const waves=[{round:15,boss:'假想敌：鳍'}];
  const withShield={round:8,visible:[{uid:1,name:'甲',gear:['不退者之盾']}],inventory:[],shop:[{i:2,n:'不退者力场',kind:'item'}],snapshot:{},waves};
  const a=prepareWaves(withShield).tips[0];
  assert.match(a.warnings.join(),/自动合成/);
  assert.match(a.advice,/不能靠分人携带规避/);
  assert.doesNotMatch(a.choices.join(),/不退者力场/);
  const withFieldInBag={round:8,visible:[],inventory:[{name:'不退者力场'}],shop:[{i:2,n:'不退者之盾',kind:'item'}],snapshot:{},waves};
  const b=prepareWaves(withFieldInBag).tips[0];
  assert.doesNotMatch(b.choices.join(),/不退者之盾/,'背包已有力场时再买盾同样会自动合成');
});
