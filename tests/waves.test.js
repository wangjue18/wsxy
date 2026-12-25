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
  assert.match(tips[2].choices[0],/不退者之盾/);
  assert.deepEqual(prepareWaves({}).tips,[]);
});
test('future preview clears transient effects, refuses past, boss and missing waves',()=>{
  const s=battleSnapshot(entry,6);
  assert.equal(s.round,6);assert.equal(s.currentRound,4);
  assert.deepEqual(s.cmdUses,[]);assert.deepEqual(s.bounties,[]);
  assert.deepEqual(entry.snapshot.cmdUses,[1]);
  for(const r of [2,7,14,15]) assert.throws(()=>battleSnapshot(entry,r));
});
