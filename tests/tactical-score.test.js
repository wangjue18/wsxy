import test from 'node:test';
import assert from 'node:assert/strict';
import {loadGeometry,waveLanes} from '../src/tactics/live-routes.js';
import {createTacticalScore} from '../src/tactics/tactical-score.js';

// The pure grid/range modules ship as JS and do not require a Live build.
const base = new URL('../upstreams/arknights-live/vendor/stronghold-sim/',import.meta.url);
const geometry = await loadGeometry(file=>import(new URL(file,base)));
const cols=21, offset=7;
const cell = (x,y)=>(x+offset)*cols+y;
const route = {start:[9,8],end:[9,2],checkpoints:[[9,6]]};
const stage = {rows:Array(19).fill('r'.repeat(cols)),devices:[]};
const ground = {cells:[8,7,6,5,4,3,2].map(y=>cell(2,y)),count:7,demand:1,weight:1,flying:false};
const field = {
  stageId:'m',rect:{r0:9,r1:12,c0:0,c1:10},players:[{}],routes:[route,{...route,start:[12,8]}],
  spawns:[{enemyKey:'a',routeIndex:0,count:4},{enemyKey:'a',routeIndex:0,count:2},
    {enemyKey:'b',routeIndex:0,count:2},{enemyKey:'fly',routeIndex:0,count:2}]
};
const ds = {getStage:()=>stage,getEnemy:id=>({motion:id==='fly'?'FLY':'WALK',blockCnt:id==='b'?3:1})};
test('only spawned routes count, merging equal paths but retaining block requirements and air units',()=>{
  const data=waveLanes(field,ds,geometry);
  assert.equal(data.cols,cols);
  assert.deepEqual(data.lanes.map(l=>[l.flying,l.demand,l.weight]),[[false,1,0.6],[false,3,0.2],[true,0,0.2]]);
  for (const lane of data.lanes) assert.deepEqual(lane.cells,ground.cells);
  const overrides={b:{stats:{blockCnt:1}}};
  assert.equal(waveLanes({...field,enemyOverrides:overrides},ds,geometry).lanes[0].weight,0.8);
  assert.equal(waveLanes({...field,routes:[]},ds,geometry),null);
  assert.equal(waveLanes({...field,spawns:[]},ds,geometry),null);
});
test('Live pathfinding respects devices, overrides and portals without inventing a line through the portal',()=>{
  const device={row:9,col:5,role:'platform',raw:{active:true,alias:'p'}};
  const devices={...ds,getStage:()=>({...stage,devices:[device]})};
  const {lanes}=waveLanes(field,devices,geometry);
  assert.ok(!lanes[0].cells.includes(cell(2,5)));
  assert.ok(lanes[2].cells.includes(cell(2,5)));
  const reset=waveLanes({...field,players:[{deviceOverrides:{p:false}}]},devices,geometry);
  assert.deepEqual(reset.lanes[0].cells,ground.cells);
  const portal={...route,checkpoints:[[9,7],{type:'DISAPPEAR'},{type:'WAIT',time:2},{type:'APPEAR',pos:[9,3]}]};
  const result=waveLanes({...field,routes:[portal]},ds,geometry);
  assert.deepEqual(result.lanes[0].cells,[8,7,3,2].map(y=>cell(2,y)));
});

const pose = (x,y,dir=1)=>({x,y,dir});
const def = {
  stats:{maxHp:2000,def:350,atk:400,aspd:100,bat:1,blockCnt:1},
  attackKind:'melee',rangeGrid:[[0,0],[0,1]],bonds:['A'],tier:3,raw:{garrisonIds:[]}
};
function scorer(units,{lane=ground,items=[],garrisons={},equipment={},high=[],transfers=[],targetBonds=[]}={}) {
  const map=new Map(ground.cells.map(k=>['9,'+k%cols,high.includes(k)?'ranged':'melee']));
  const player={bonds:{A:{active:true},B:{active:true},C:{active:false},D:{active:true}},
    units:units.map((_,i)=>({uid:i,items:items[i]}))};
  const loadouts=units.map((d,i)=>({uid:i,def:{...def,...d},fields:{bondList:transfers[i]}}));
  return createTacticalScore({lanes:[lane],cols,offset,map,geometry,loadouts,player,
    raw:{garrisons,items:equipment,bonds:{D:{noStack:true}}},targetBonds});
}
test('covering the blocker with damage, healing and backup increases tactical value',()=>{
  const score=scorer([{},{attackKind:'heal'},{}]);
  const best=score([pose(2,5),pose(3,5,2),pose(2,4)]).combat;
  assert.ok(best>score([pose(2,5),pose(3,5,0),pose(2,4)]).combat);
  assert.ok(best>score([pose(2,5),pose(3,5,2),pose(2,4,3)]).combat);
  assert.ok(best>score([pose(2,5),pose(3,5,2),pose(2,2)]).combat);
});
test('block demand, equipment, high ground and anti-air change the applicable bonuses',()=>{
  const lane={...ground,demand:3};
  const units=[pose(2,5)];
  const equipment={shield:{buffs:[{bb:{block_cnt:2}}]}};
  const opts={lane,equipment,items:[['shield']]};
  const blocked=scorer([{}],opts)(units).combat;
  const weak=scorer([{}],{lane})(units).combat;
  assert.ok(blocked>weak);
  assert.equal(scorer([{}],{...opts,high:[cell(2,5)]})(units).combat,weak);
  const air={lane:{...ground,flying:true,demand:0}};
  const noAir=scorer([{}],air)(units).combat;
  assert.equal(noAir,scorer([{}],{...opts,...air})(units).combat);
  const antiAir=scorer([{canHitFly:true}],air);
  assert.ok(antiAir(units).combat>noAir);
  assert.ok(antiAir([pose(3,5,2)]).combat>antiAir([pose(3,5,0)]).combat);
});
test('directional and row traits count only active loadout bonds, and kill coverage respects caps',()=>{
  const trait={raw:{garrisonIds:['g']}};
  const lineup=[pose(2,5),pose(2,6),pose(2,4)];
  for (const dir of ['front','behind']) {
    const g={effectKey:'SERVER_ADD_BOND_POSITION',bb:{count:3},bbStr:{dir}};
    const score=scorer([trait,{},{bonds:['C']}],{garrisons:{g},transfers:[[],['B','A','C','D']]});
    assert.equal(score(lineup).stack,dir==='front'?6:0);
    assert.equal(score([pose(2,5,3),...lineup.slice(1)]).stack,dir==='front'?0:6);
  }
  const row={bbStr:{add_method:'same_row',bond:'A,C'},bb:{multi:2}};
  assert.equal(scorer([trait,{},{}],{garrisons:{g:row}})(lineup).stack,6);
  const g={effectType:'ADD_BOND',bbStr:{garrison_event_key:'gar_event_enemykilled_inrange',bond_id:'B'},
    bb:{bond_add_count:3,max_add_count_per_battle:4}};
  const kills=scorer([trait],{garrisons:{g}});
  assert.equal(kills([pose(2,5)]).stack,4);
  assert.equal(kills([pose(3,5)]).stack,0);
});

test('effective-bond targets add a target-aware stack proxy without removing broad exploration',()=>{
  const trait={raw:{garrisonIds:['g']}};
  const kill={effectType:'ADD_BOND',bbStr:{garrison_event_key:'gar_event_enemykilled_inrange',bond_id:'A,B'},
    bb:{bond_add_count:3,max_add_count_per_battle:20}};
  const positions=[pose(2,5)];
  const all=scorer([trait],{garrisons:{g:kill},targetBonds:[]})(positions);
  const onlyA=scorer([trait],{garrisons:{g:kill},targetBonds:['A']})(positions);
  const onlyB=scorer([trait],{garrisons:{g:kill},targetBonds:['B']})(positions);
  const unrelated=scorer([trait],{garrisons:{g:kill},targetBonds:['arcaneShip']})(positions);
  assert.ok(all.stack>0);
  assert.equal(all.stack,onlyA.targetStack+onlyB.targetStack);
  assert.equal(onlyA.stack,all.stack,'broad stack proxy stays available for exploration');
  assert.ok(onlyA.targetStack>0 && onlyA.targetStack<all.stack);
  assert.equal(unrelated.targetStack,0);
  assert.equal(onlyA.combat,all.combat,'target bonds must not distort the combat proxy');
  const row={bbStr:{add_method:'same_row',bond:'A,C'},bb:{multi:2}};
  const lineup=[pose(2,5),pose(2,6),pose(2,4)];
  const rowAll=scorer([trait,{},{}],{garrisons:{g:row}})(lineup);
  const rowA=scorer([trait,{},{}],{garrisons:{g:row},targetBonds:['A']})(lineup);
  const rowC=scorer([trait,{},{}],{garrisons:{g:row},targetBonds:['C']})(lineup);
  assert.equal(rowA.targetStack,rowAll.stack);
  assert.equal(rowC.targetStack,0);
});
