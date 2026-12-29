import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {captureOpening,loadCheckpoint,saveCheckpoint,matchesCheckpoint,restoreOpening}=require('../src/tactics/opening-checkpoint.cjs');

function completeEngine(){
  const profiles=new Map([[1,{uid:' teammate',initialBandId:'band_mech'}],[2,{uid:'self',initialBandId:'band_duet'}]]);
  const loadouts=new Map([[1,[{chessId:'chess_a',charId:'char_a',skillIndex:1,bondList:['x']}]],
    [2,[{chessId:'chess_b',charId:'char_b',skillIndex:2,bondList:[]}]]]);
  return {
    current:{mySeat:2,gameVersion:'V3_1_1',round:6,mapId:'map_test',modeId:'mode_multi_abyss',
      wavePlan:[{round:6,total:2,actions:[{id:'enemy_a',count:2,index:0}]}],plannedBosses:{normal:{name:'boss'}}},
    state:{mapId:'map_test',modeId:'mode_multi_abyss',round:6,phase:'prep',wavePlan:[]},
    roster:{chars:[{entityId:101,chess:1},{entityId:102,chess:2}],items:[]},
    teammateRosters:new Map([[1,{chars:[{entityId:201,chess:3}],items:[]}]]),
    playerProfiles:profiles,playerLoadouts:loadouts,
    enemyPoolTypes:['ELEMENT','CRITIC'],enemyPoolFromStart:true,roundEnemyTypes:new Map([[6,'ELEMENT']]),matchSeed:12345,
  };
}

test('opening checkpoint captures only immutable match context, never the current board/shop',()=>{
  const engine=completeEngine();
  const cp=captureOpening(engine,1000);
  assert.equal(cp.schema,'wsxy.opening-checkpoint/1');
  assert.equal(cp.mapId,'map_test');
  assert.equal(cp.modeId,'mode_multi_abyss');
  assert.equal(cp.matchSeed,12345);
  assert.deepEqual(cp.enemyPoolTypes,['ELEMENT','CRITIC']);
  assert.deepEqual(cp.roundEnemyTypes,[[6,'ELEMENT']]);
  assert.equal(cp.wavePlan.length,1);
  assert.equal('board' in cp,false);
  assert.equal('shop' in cp,false);
  delete engine.current.mapId;
  assert.equal(captureOpening(engine,1000),null);
});

test('checkpoint round-trips locally and rejects stale, different-seat, different-seed or different-roster matches',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wsxy-opening-'));
  try{
    const file=path.join(dir,'opening-checkpoint.json');
    const engine=completeEngine();
    assert.equal(saveCheckpoint(file,engine,1000),true);
    const cp=loadCheckpoint(file);
    assert.equal(cp.mapId,'map_test');
    assert.equal(matchesCheckpoint(engine,cp,1000+1000),true);
    assert.equal(matchesCheckpoint(engine,cp,1000+31*60*1000),false);
    const otherSeat={...engine,current:{...engine.current,mySeat:3}};
    assert.equal(matchesCheckpoint(otherSeat,cp,2000),false);
    const otherSeed={...engine,matchSeed:54321};
    assert.equal(matchesCheckpoint(otherSeed,cp,2000),false);
    const otherRoster={...engine,roster:{chars:[{entityId:101,chess:99},{entityId:999,chess:98}]},teammateRosters:new Map()};
    assert.equal(matchesCheckpoint(otherRoster,cp,2000),false);
    fs.writeFileSync(file,'{broken');
    assert.equal(loadCheckpoint(file),null);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('restoring a mid-join engine fills opening context without overwriting current-round state',()=>{
  const engine=completeEngine();
  const cp=captureOpening(engine,1000);
  const partial={
    current:{...engine.current,mapId:null,modeId:null,wavePlan:[]},
    state:{mapId:null,modeId:null,round:6,phase:'prep',wavePlan:[],board:['live-board'],gold:9},
    roster:engine.roster,teammateRosters:engine.teammateRosters,playerProfiles:new Map(),playerLoadouts:new Map(),
    enemyPoolTypes:[],enemyPoolFromStart:false,roundEnemyTypes:new Map(),
  };
  assert.equal(matchesCheckpoint(partial,cp,2000),true);
  assert.equal(restoreOpening(partial,cp),true);
  assert.equal(partial.state.mapId,'map_test');
  assert.equal(partial.state.modeId,'mode_multi_abyss');
  assert.equal(partial.state.round,6);
  assert.equal(partial.state.gold,9);
  assert.deepEqual(partial.state.board,['live-board']);
  assert.equal(partial.playerProfiles.get(2).initialBandId,'band_duet');
  assert.equal(partial.playerLoadoutByKey.get(2).get('chess_b').skillIndex,2);
  assert.deepEqual(partial.enemyPoolTypes,['ELEMENT','CRITIC']);
  assert.equal(partial.matchSeed,12345);
  assert.equal(partial.roundEnemyTypes.get(6),'ELEMENT');
  // Hydrated values are copies; later subscriptions/edit snapshots cannot mutate the checkpoint.
  partial.playerLoadouts.get(2)[0].skillIndex=0;
  partial.state.wavePlan[0].total=99;
  assert.equal(cp.loadouts.find(([seat])=>seat===2)[1][0].skillIndex,2);
  assert.equal(cp.wavePlan[0].total,2);
});
