import test from 'node:test';
import assert from 'node:assert/strict';
import {nextOverlay} from '../src/tactics/overlay-live.js';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const score={leaks:0,layers:4,worst:0,clear:1,byBond:{A:4},board:[{uid:1,x:2,y:2,dir:0}],changes:0};
const result={baseline:score,guard:score,stack:score,balance:score,scores:[score],same:true,seeds:4,provisional:true};
test('partial results survive progress while applications freeze the exact selected board',async()=>{
 let s=nextOverlay(null,{type:'opening',follow:true});
 s=nextOverlay(s,{type:'view',revision:1,round:5,seat:1,board:score.board,ctx:{units:[],bondNames:{}}});
 s=nextOverlay(s,{type:'partial',revision:1,result});
 assert.equal(s.status,'running');assert.equal(s.result.provisional,true);
 s=nextOverlay(s,{type:'progress',revision:1,done:6,limit:32,seeds:4});
 assert.ok(s.result);
 s=nextOverlay(s,{type:'applied',revision:1,plan:'guard',score});
 assert.equal(s.appliedPlan,'guard');
 const {matchesWsxyState}=await import('../upstreams/arknights-live/ui/shared/wsxy-tactics.ts');
 const identity={round:5,mySeat:1,board:[{id:1,x:3,y:2,dn:1}]};
 assert.equal(matchesWsxyState(s,identity),true,'manual moves keep the pinned reference visible');
 assert.equal(matchesWsxyState(s,{...identity,round:6}),false);
 assert.equal(matchesWsxyState(s,{...identity,viewingSeat:2}),false);
 s=nextOverlay(s,{type:'released',revision:1});
 assert.ok(s.result,'releasing a reference preserves battle-phase intel');
 assert.equal(s.appliedPlan,undefined);
 s=nextOverlay(s,{type:'loading',revision:2});
 assert.equal(s.appliedPlan,undefined);
});
test('teammate simulation results do not serialize placement proposals',()=>{
 const s=nextOverlay(nextOverlay(nextOverlay(null,{type:'opening',follow:true}),
 {type:'view',revision:1,seat:2,round:3,board:score.board,ctx:{units:[]}}),
 {type:'result',revision:1,result:{...result,provisional:false,simulationOnly:true}});
 assert.equal(s.result.simulationOnly,true);assert.deepEqual(s.result.plans,[]);
});
