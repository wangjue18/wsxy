import test from 'node:test';
import assert from 'node:assert/strict';
import {sortBattleRows} from '../src/core/battle.js';

test('battle comparisons preserve same-name rows, unknowns, ties and original order',()=>{
  const rows=[null,0,7,7,undefined].map((shield,id)=>({name:'甲',id,shield}));
  assert.deepEqual(sortBattleRows(rows,'shield').map(r=>r.id),[2,3,1,0,4]);
  assert.deepEqual(sortBattleRows(rows,'').map(r=>r.id),[0,1,2,3,4]);
});
