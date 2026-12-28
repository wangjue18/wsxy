import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {countOperatorAcquisitions} from '../upstreams/arknights-live/src/engine/acquisition.ts';
import {layout, replayEngine} from '../src/tactics/runtime.js';

const N=1, E=101;
const families={isElite:chess=>chess>=100,baseOf:chess=>chess>=100?chess-100:chess,mergeNeed:()=>3};
const count=(previous,next)=>countOperatorAcquisitions(previous,next,families);
const specialFamilies={...families,mergeNeed:chess=>chess===N||chess===E?2:3};
const countSpecial=(previous,next)=>countOperatorAcquisitions(previous,next,specialFamilies);
const unit=(id,chess=N)=>({id,chess});
const require=createRequire(import.meta.url);

test('new normal operators count once and an unchanged resync counts nothing',()=>{
  const previous=[unit(1)];
  const once=count(previous,[...previous,unit(2)]);
  assert.deepEqual(once,{gained:1,normal:1,directElite:0,mergedAcquisitions:0,merges:0});
  assert.equal(count([...previous,unit(2)],[...previous,unit(2)]).gained,0);
});

test('a directly granted golden counts once even when normal copies of the family survive',()=>{
  const previous=[unit(1),unit(2,N),unit(3,2)];
  const next=[...previous,unit(4,E)];
  assert.deepEqual(count(previous,next),{gained:1,normal:0,directElite:1,mergedAcquisitions:0,merges:0});
  assert.equal(count(next,next).gained,0,'subsequent authoritative resync must not recount the gift');
  assert.equal(count(previous,[...previous,unit(4,E),unit(5,E)]).directElite,2);
});

test('ordinary three-to-one merge of already-owned copies is not a new acquisition',()=>{
  const previous=[unit(1),unit(2),unit(3)];
  const next=[unit(4,E)];
  assert.deepEqual(count(previous,next),{gained:0,normal:0,directElite:0,mergedAcquisitions:0,merges:1});
});

test('the final copy that completes a merge counts once, not the resulting golden as well',()=>{
  const beforeTwo=[unit(1),unit(2)];
  assert.deepEqual(count(beforeTwo,[unit(3,E)]),{gained:1,normal:0,directElite:0,mergedAcquisitions:1,merges:1});
});

test('星极-style two-copy operators count both newly obtained copies whether seen separately or as one merged elite',()=>{
  // Observed one by one: first copy is normal (+1), second turns it into elite (+1).
  assert.deepEqual(countSpecial([], [unit(1,N)]),{gained:1,normal:1,directElite:0,mergedAcquisitions:0,merges:0});
  assert.deepEqual(countSpecial([unit(1,N)],[unit(2,E)]),{gained:1,normal:0,directElite:0,mergedAcquisitions:1,merges:1});
  // Both arrived between two authoritative observations: the lone elite is the merge of two new copies.
  assert.deepEqual(countSpecial([], [unit(2,E)]),{gained:2,normal:0,directElite:0,mergedAcquisitions:2,merges:1});
  // Two copies already owned simply merge: no new acquisition.
  assert.deepEqual(countSpecial([unit(1,N),unit(2,N)],[unit(3,E)]),{gained:0,normal:0,directElite:0,mergedAcquisitions:0,merges:1});
  // An existing normal survives beside a newly granted elite: that elite is a direct gift (+1), not two merged copies.
  assert.deepEqual(countSpecial([unit(1,N)],[unit(1,N),unit(2,E)]),{gained:1,normal:0,directElite:1,mergedAcquisitions:0,merges:0});
});

test('engine data exposes the real per-operator merge requirement instead of assuming three for everyone',()=>{
  const root=new URL('../upstreams/arknights-live/',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
  const {loadChessData}=require('../upstreams/arknights-live/dist/engine/chess.js');
  const data=loadChessData(root);
  assert.equal(data.mergeCopies.get('chess_char_2_18_a'),2,'星极需要两张普通副本合成精锐');
  assert.equal(data.mergeCopies.get('chess_char_1_03_a'),3,'普通干员仍是三张规则');
  assert.equal(data.charIds.get(230),'chess_char_2_18_a');
  assert.equal(data.charIds.get(231),'chess_char_2_18_b');
});

test('one or two copies arriving and being immediately absorbed are counted by copy delta',()=>{
  assert.deepEqual(count([unit(1)],[unit(2,E)]),{gained:2,normal:0,directElite:0,mergedAcquisitions:2,merges:1});
  assert.equal(count([],[unit(1,E)]).gained,1,'a lone golden from an empty family is a direct grant');
  assert.equal(count([unit(1),unit(2)],[unit(3,E)]).gained,1);
});

test('a merge and a direct elite in the same family count both real acquisitions',()=>{
  const previous=[unit(1,N),unit(2,N),unit(3,2)];
  const next=[unit(4,E),unit(5,E)];
  assert.deepEqual(count(previous,next),{gained:2,normal:0,directElite:1,mergedAcquisitions:1,merges:1});
});

test('a surviving new normal beside a direct elite in one family is counted once, not as part of the elite',()=>{
  assert.deepEqual(count([], [unit(1,N),unit(2,E)]),{gained:2,normal:1,directElite:1,mergedAcquisitions:0,merges:0});
  assert.deepEqual(count([unit(1,N)], [unit(1,N),unit(2,N),unit(3,E)]),
    {gained:2,normal:1,directElite:1,mergedAcquisitions:0,merges:0});
});

test('an existing elite plus one ordinary, or a pure old merge plus one ordinary, counts only the new ordinary',()=>{
  // Reported case B: one elite already survives; only the newly acquired ordinary counts.
  assert.deepEqual(count([unit(1,E)], [unit(1,E),unit(2,N)]),
    {gained:1,normal:1,directElite:0,mergedAcquisitions:0,merges:0});
  // Three old normals became an elite while an additional ordinary arrives: the merge itself is not an acquisition.
  assert.deepEqual(count([unit(1,N),unit(2,N),unit(3,N)], [unit(10,E),unit(4,N)]),
    {gained:1,normal:1,directElite:0,mergedAcquisitions:0,merges:1});
});

test('selling an old normal and obtaining another normal does not erase the acquisition',()=>{
  assert.deepEqual(count([unit(1)],[unit(2)]),{gained:1,normal:1,directElite:0,mergedAcquisitions:0,merges:0});
});

test('an entity id that flickers out of the exposed owned roster is never counted twice',()=>{
  const seen=new Set();
  const first=countOperatorAcquisitions([unit(1)],[unit(1),unit(2)],families,seen);
  assert.equal(first.gained,1);
  for(const u of [unit(1),unit(2)])seen.add(u.id);
  // Temporary-zone/full-bench sync hides and then restores the same entity id.
  assert.equal(countOperatorAcquisitions([unit(1)],[unit(1),unit(2)],families,seen).gained,0);
});

test('both authoritative gain counter and layer attribution use the shared roster-delta counter',()=>{
  const base=new URL('../upstreams/arknights-live/src/engine/',import.meta.url);
  const engine=readFileSync(new URL('engine.ts',base),'utf8');
  const attribution=readFileSync(new URL('attribution.ts',base),'utf8');
  assert.match(engine,/countOperatorAcquisitions\(rosterMembers\(prev\?\.chars \?\? \[\]\), rosterMembers\(roster\.chars\)/);
  assert.match(attribution,/countOperatorAcquisitions\(attrRosterMembers\(this\.prevRoster\), attrRosterMembers\(snap\)/);
  assert.match(engine,/mergeNeed: chess => this\.data\.mergeCopies\.get/);
  assert.match(attribution,/mergeNeed: chess => this\.data\.mergeCopies\.get/);
  assert.doesNotMatch(engine,/if \(this\.data\.upgraded\.has\(this\.data\.charIds\.get\(c\.chess\) \?\? ''\)\) continue;/);
  assert.doesNotMatch(attribution,/this\.roundGainCharCount \+= newlySeen/);
});

test('public replay keeps roundStat acquisitions and layer-attribution acquisitions in lockstep',()=>{
  const root=new URL('../upstreams/arknights-live',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1');
  const {engine,frames}=replayEngine(layout(root),root+'/scripts/fixtures/records/fixture-v3_1_1-single-full.jsonl');
  let checks=0;
  for(const frame of frames){
    engine.push(frame);
    const state=engine.current;
    if(state.phase!=='prep'||state.round<1||state.round>13)continue;
    const stats=engine.roundActionStats;
    assert.equal(stats.gainedChess,engine.attributor.roundGainCharCount,
      `R${state.round}: 数据统计与叠层归因必须使用同一获得计数`);
    checks++;
  }
  assert.ok(checks>0,'replay should cover at least one prep snapshot');
});

test('unknown random grants are explicitly non-zero and warnings stay visible on the compact tactics card',()=>{
  const runtime=readFileSync(new URL('../src/tactics/runtime.js',import.meta.url),'utf8');
  const widget=readFileSync(new URL('../upstreams/arknights-live/ui/overlay/widgets/WsxyTacticsWidget.tsx',import.meta.url),'utf8');
  assert.match(runtime,/随机获得干员[^\n]*未知收益不等于零/);
  assert.match(runtime,/随机获得装备[^\n]*未知收益不等于零/);
  assert.doesNotMatch(widget,/\{detailed && result\.assumptions\.length > 0 &&/);
  assert.match(widget,/\{result\.assumptions\.length > 0 && \(\s*<span class="wsxy-assumption">/);
});
