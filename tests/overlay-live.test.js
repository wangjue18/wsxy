import test from 'node:test';
import assert from 'node:assert/strict';
import { boardSignature, nextOverlay, summarizePlacement, OVERLAY_SCHEMA } from '../src/tactics/overlay-live.js';

const board = [
  {uid:2,name:'截云',x:5,y:6,dir:1},
  {uid:1,name:'余',x:4,y:7,dir:3},
];
const score = (leaks, layers, extra = {}) => ({
  leaks, worst: Math.ceil(leaks), clear: leaks ? 0 : 0.5, layers, changes: 1,
  byBond:{yanShip:layers, empty:0}, board,
  ...extra,
});
const variant = n => board.map((u,i)=>i===0?{...u,y:u.y+n}:u);

test('overlay board signature is stable across board ordering and follows movement', () => {
  assert.equal(boardSignature(board), boardSignature([...board].reverse()));
  assert.equal(boardSignature([{...board[0],x:4},board[1]]), '1:4:7:3|2:4:6:1');
});

test('placement summary keeps the three distinct recommendations and slims scores', () => {
  const baseline = score(2, 6, {changes:0});
  const guard = score(0, 8, {board:variant(1)});
  const stack = score(1, 14, {board:variant(2)});
  const balance = score(0.5, 11, {board:variant(3)});
  const summary = summarizePlacement({baseline,guard,stack,balance,same:false,mapName:'测试图',count:5,
    evaluated:12,seeds:2,targetRound:9,assumptions:['假设'],search:{iterations:1800,scored:900,submitted:3}},{yanShip:'炎', empty:'空'});
  assert.deepEqual(summary.search,{scored:900,submitted:3});
  assert.equal(summary.evaluated,12);
  assert.deepEqual(summary.plans.map(p=>[p.key,p.label,p.layers]),[['guard','保血',8],['stack','叠层最高',14],['balance','平衡',11]]);
  assert.deepEqual(summary.original.byBond,{yanShip:6});
  assert.deepEqual(summary.bondNames,{yanShip:'炎',empty:'空'});
  assert.equal(summary.plans[0].board.length,2);
});

test('placement summary retains all three objectives when their recommended layouts coincide', () => {
  const baseline = score(2, 6);
  const guard = score(0, 8, {board:variant(1)});
  const alternative = score(0.5, 7, {board:variant(2)});
  const summary = summarizePlacement({baseline,guard,
    stack:JSON.parse(JSON.stringify(guard)),balance:JSON.parse(JSON.stringify(guard)),alternative,same:true},{});
  assert.deepEqual(summary.plans.map(p=>[p.key,p.label,p.sameAs]),
    [['guard','保血',undefined],['stack','叠层最高','guard'],['balance','平衡','guard']]);
  assert.equal(summary.same,true);
  const two=summarizePlacement({baseline,guard,stack:alternative,balance:JSON.parse(JSON.stringify(guard)),same:false},{});
  assert.deepEqual(two.plans.map(p=>p.key),['guard','stack','balance']);
  assert.equal(two.plans[2].sameAs,'guard');
});

test('placement summary carries board tiles, summons and portraits for the overlay diagram', () => {
  const baseline=score(2,6,{board:board.map(u=>({...u,charId:u.uid===1?'char_yu':'char_meteo'}))});
  baseline.byUnit={1:{yanShip:2},2:{yanShip:1}};
  baseline.byStage={battle:{yanShip:2},prepEnd:{yanShip:1}};
  baseline.diagnosis={kind:'timeout',summary:'超时没清完 · 均剩 2 只',details:['时限内没清完。'],timeoutRate:1,
    topLeaked:[{id:'enemy_a',name:'甲',avgCount:2,flying:false}]};
  const result={baseline,guard:score(0,8,{board:variant(1)}),stack:score(1,14,{board:variant(2)}),
    balance:score(0.5,11,{board:variant(3)}),same:false,assumptions:[],
    tiles:[{x:4,y:7,type:'melee'},{x:5,y:5,type:'ranged'},{bad:true}],targetRound:9};
  const summary=summarizePlacement(result,{},{1:'char_yu',2:'char_meteo'},[{ownerUid:1,x:3,y:3}]);
  assert.deepEqual(summary.tiles,[{x:4,y:7,type:'melee'},{x:5,y:5,type:'ranged'}]);
  assert.deepEqual(summary.summons,[{ownerUid:1,x:3,y:3}]);
  assert.equal(summary.original.board[0].charId,'char_meteo');
  assert.equal(summary.original.board[1].charId,'char_yu');
  assert.equal(summary.plans[0].board[0].charId,'char_meteo');
  assert.deepEqual(summary.original.byUnit,{1:{yanShip:2},2:{yanShip:1}});
  assert.deepEqual(summary.original.byStage,{battle:{yanShip:2},prepEnd:{yanShip:1}});
  assert.equal(summary.original.diagnosis.kind,'timeout');
  assert.equal(summary.original.diagnosis.topLeaked[0].name,'甲');
});

test('placement summary exposes effective-bond choices and targeted layer totals', () => {
  const baseline=score(1,10,{byBond:{yanShip:8,skillfulShip:2}});
  const stack=score(1,14,{board:variant(1),byBond:{yanShip:5,skillfulShip:9}});
  const guard=score(0,4,{board:variant(2),byBond:{docShip:4}});
  const result={baseline,guard,stack,balance:guard,same:false,assumptions:[],
    scores:[baseline,guard,stack],targetBonds:['yanShip']};
  const summary=summarizePlacement(result,{yanShip:'炎',skillfulShip:'灵巧',docShip:'医疗'});
  assert.deepEqual(summary.targetBonds,['yanShip']);
  assert.deepEqual(summary.bondChoices,['yanShip','skillfulShip','docShip']);
  assert.equal(summary.original.effectiveLayers,8);
  assert.equal(summary.original.layers,10);
  assert.equal(summary.plans.find(p=>p.key==='stack').effectiveLayers,5);
  assert.equal(summary.plans.find(p=>p.key==='guard').effectiveLayers,0);
});

test('view message carries portrait ids into the result and summons into the board picture', () => {
  let state=nextOverlay(null,{type:'opening',follow:true},1);
  state=nextOverlay(state,{type:'view',revision:1,round:9,seat:2,profile:'quick',locked:[],
    ctx:{bondNames:{yanShip:'炎'}},board:[{uid:1,charId:'char_yu',name:'余',x:4,y:7,dir:1}],
    summons:[{ownerUid:1,x:5,y:5,dir:2}]},2);
  state=nextOverlay(state,{type:'result',revision:1,result:{baseline:score(2,6,{board:board.map(u=>({...u,charId:u.uid===1?'char_yu':'char_meteo'}))}),
    guard:score(0,1),stack:score(0,1),balance:score(0,1),same:true,assumptions:[],tiles:[{x:4,y:7,type:'melee'}]}},3);
  assert.equal(state.result.original.board.find(u=>u.uid===1).charId,'char_yu');
  assert.deepEqual(state.result.original.board.find(u=>u.uid===1).charId,'char_yu');
  assert.deepEqual(state.result.summons,[{ownerUid:1,x:5,y:5}]);
  assert.equal(state.result.tiles[0].type,'melee');
});

test('view carries WYX future waves and targeted advice; waiting during combat keeps the ready forecast', () => {
  let state=nextOverlay(null,{type:'opening',follow:true},1);
  state=nextOverlay(state,{type:'view',revision:1,round:6,seat:3,profile:'quick',locked:[],ctx:{bondNames:{skillfulShip:'灵巧'},units:[],
    items:[{name:'灵巧涡轮手套',tier:2},{name:'维式重锤',tier:1},{name:'灵巧涡轮手套',tier:2}],
    shop:[{i:0,n:'艾丝黛尔',kind:'char',p:2},{i:4,n:'灵巧涡轮手套',kind:'item',p:2},{i:5,n:'维式重锤',kind:'item',p:1,sold:true},{i:9,n:''}]},
    equipmentSources:[{operator:'承曦格雷伊',items:['灵巧涡轮手套','精准狙击镜'],reasons:['<获得时>获得一件灵巧涡轮手套或精准狙击镜']}],
    board,summons:[],
    waves:[{round:6,label:'频次',boss:'',enemies:[{name:'磨砻',count:12}]},{round:7,label:'致命',boss:'',enemies:[{name:'雪怪小队',count:8}]}],
    tips:[{reason:'致命 · 给关键位留保命手段',advice:'避免主输出和治疗一起承伤。',rounds:[7],warnings:['防冻结'],notes:[{text:'冰原卫法者倒下会施加寒冷',rounds:[7],choices:[]}],choices:['不退者之盾']}]},2);
  assert.equal(state.intel.waves.length,2);
  assert.equal(state.intel.tips[0].reason,'致命 · 给关键位留保命手段');
  assert.deepEqual(state.intel.shop,[{i:0,n:'艾丝黛尔',kind:'char',p:2},{i:4,n:'灵巧涡轮手套',kind:'item',p:2},{i:5,n:'维式重锤',kind:'item',p:1,sold:true}]);
  assert.deepEqual(state.intel.equipmentCatalog,[{name:'维式重锤',tier:1},{name:'灵巧涡轮手套',tier:2}]);
  assert.deepEqual(state.intel.equipmentSources,[{operator:'承曦格雷伊',items:['灵巧涡轮手套','精准狙击镜'],reasons:['<获得时>获得一件灵巧涡轮手套或精准狙击镜']}]);
  assert.deepEqual(state.intel.tips[0].rounds,[7]);
  assert.deepEqual(state.intel.tips[0].warnings,['防冻结']);
  state=nextOverlay(state,{type:'progress',revision:1,done:1,limit:12,seeds:2,profile:'quick',locked:[]},3);
  state=nextOverlay(state,{type:'result',revision:1,result:{baseline:score(0,1),guard:score(0,1),stack:score(0,1),balance:score(0,1),same:true,assumptions:[]}},4);
  assert.equal(state.intel.waves[1].round,7);
  const duringCombat=nextOverlay(state,{type:'waiting',revision:2,message:'等待本席进入休整期'},5);
  assert.equal(duringCombat.status,'ready');
  assert.equal(duringCombat.round,6);
  assert.deepEqual(duringCombat.intel,state.intel);
  assert.equal(duringCombat.updatedAt,5);
  const nextRound=nextOverlay(duringCombat,{type:'view',revision:3,round:7,seat:3,profile:'quick',locked:[],ctx:{bondNames:{},units:[]},board:[],waves:[],tips:[]},6);
  assert.equal(nextRound.status,'loading');
  assert.equal(nextRound.result,undefined);
  assert.equal(nextRound.intel.waves.length,0);
});

test('overlay state lifecycle: view, running, result, verification ignored and stale revisions rejected', () => {
  const opening = nextOverlay(null,{type:'opening',follow:true},1);
  assert.equal(opening.status,'waiting');
  const view = nextOverlay(opening,{type:'view',revision:2,round:9,seat:1,gameVersion:'V3_1_1',profile:'quick',
    locked:[7],ctx:{bondNames:{yanShip:'炎'}},board},2);
  assert.equal(view.status,'loading');
  assert.equal(view.round,9);
  assert.equal(view.boardSignature,boardSignature(board));
  assert.deepEqual(view.locked,[7]);
  const running = nextOverlay(view,{type:'progress',revision:2,done:3,limit:12,seeds:2,profile:'quick',locked:[7]},3);
  assert.equal(running.status,'running');
  assert.deepEqual(running.progress,{done:3,limit:12,seeds:2});
  const result = {baseline:score(2,6),guard:score(0,8,{board:variant(1)}),stack:score(1,14,{board:variant(2)}),
    balance:score(0.5,11,{board:variant(3)}),same:false,
    mapName:'测试图',count:5,evaluated:12,seeds:2,targetRound:9,assumptions:[]};
  const ready = nextOverlay(running,{type:'result',revision:2,result,profile:'quick',locked:[7]},4);
  assert.equal(ready.status,'ready');
  assert.equal(ready.result.plans.length,3);
  assert.equal(ready.result.bondNames.yanShip,'炎');
  assert.equal(nextOverlay(ready,{type:'verified',revision:2,report:{}},5),null);
  assert.equal(nextOverlay(ready,{type:'progress',revision:1,done:0,limit:12,seeds:2},6),null);
  assert.equal(nextOverlay(ready,{type:'error',revision:2,message:'失败'},7).result,undefined);
});

test('overlay state carries effective-bond selection through progress and result', () => {
  let state=nextOverlay(null,{type:'opening',follow:true},1);
  state=nextOverlay(state,{type:'view',revision:1,round:9,seat:1,profile:'normal',ctx:{bondNames:{yanShip:'炎'}},
    board,targetBonds:[]},2);
  assert.deepEqual(state.targetBonds,[]);
  state=nextOverlay(state,{type:'progress',revision:1,done:0,limit:32,seeds:12,profile:'normal',
    targetBonds:['yanShip'],locked:[]},3);
  assert.deepEqual(state.targetBonds,['yanShip']);
  assert.equal(state.progress.limit,32);
  const result={baseline:score(2,6),guard:score(0,8,{board:variant(1)}),stack:score(1,14,{board:variant(2)}),
    balance:score(0.5,11,{board:variant(3)}),same:false,assumptions:[],targetBonds:['yanShip']};
  state=nextOverlay(state,{type:'result',revision:1,result,profile:'normal',targetBonds:['yanShip'],locked:[]},4);
  assert.deepEqual(state.targetBonds,['yanShip']);
  assert.deepEqual(state.result.targetBonds,['yanShip']);
  assert.equal(state.result.plans[0].effectiveLayers,8);
  assert.deepEqual(state.bondChoices,['yanShip']);
  state=nextOverlay(state,{type:'progress',revision:1,done:0,limit:32,seeds:12,profile:'normal',targetBonds:[],locked:[]},5);
  assert.deepEqual(state.targetBonds,[]);
  assert.equal(state.result,undefined);
  assert.deepEqual(state.bondChoices,['yanShip'],'the selector survives clearing the previous recommendation');
  const changed={...result,baseline:score(0,2,{byBond:{docShip:2}}),scores:[],targetBonds:[],
    guard:score(0,2,{byBond:{docShip:2}}),stack:null,balance:null};
  state=nextOverlay(state,{type:'partial',revision:1,result:changed,targetBonds:[]},6);
  assert.deepEqual(state.bondChoices,['yanShip','docShip'],'new samples must not remove earlier choices');
  state=nextOverlay(state,{type:'view',revision:2,round:10,seat:1,board,ctx:{bondNames:{}}},7);
  assert.deepEqual(state.bondChoices,[],'choices do not leak into the next board revision');
});

test('overlay state marks a non-follow session inactive and drops old result on loading', () => {
  let state = nextOverlay(null,{type:'opening',follow:true},1);
  state = nextOverlay(state,{type:'view',revision:1,round:3,seat:1,profile:'quick',locked:[],ctx:{bondNames:{}},board},2);
  state = nextOverlay(state,{type:'result',revision:1,result:{baseline:score(0,1),guard:score(0,1),stack:score(0,1),balance:score(0,1),same:true,assumptions:[]}},3);
  assert.equal(state.status,'ready');
  const loading=nextOverlay(state,{type:'loading',revision:2,index:0},4);
  assert.equal(loading.status,'loading');
  assert.equal(loading.result,undefined);
  const off=nextOverlay(state,{type:'opening',follow:false},5);
  assert.equal(off.follow,false);
  assert.equal(off.status,'inactive');
  assert.equal(off.schema,OVERLAY_SCHEMA);
});
