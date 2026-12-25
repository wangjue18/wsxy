import test from 'node:test';
import assert from 'node:assert/strict';
import {supportHistory,afterSupport,settlement} from '../src/tactics/review.js';
import {scoreRuns} from '../src/tactics/placement.js';
const a={round:3,status:'settled',hasSettlement:true,total:8,caught:6,defenders:[{seat:3,caught:6}],
  players:[{seat:1,leaks:4,caught:2,finalLeaks:1,timeoutLeaks:1}]};

test('support scenarios only use previous settled local leaks, applied per run before averaging',()=>{
  const support=supportHistory([a,{...a,round:4},{...a,status:'partial'},{...a,hasSettlement:false}],1,4);
  assert.equal(support.length,1);
  assert.equal(afterSupport(support,[0,4]),1);
  assert.equal(afterSupport([], [1]),null);
  assert.equal(scoreRuns([0,4].map(leaks=>({support,leaks,gains:{}}))).remaining,1);
  assert.deepEqual(supportHistory([a],2,4),[]);
});
test('settlement keeps local and team leaks separate and omits unknown damage',()=>{
  const state={assistances:[a],damage:[{round:14,players:[{seat:1,damage:null},{seat:2,damage:0}]}]};
  assert.equal(settlement(state,3,1).saved,2);
  assert.equal(settlement(state,3,1).caught,6);
  assert.equal(settlement(state,14,1).players.length,1);
  assert.equal(settlement(state,2,1),null);
});
