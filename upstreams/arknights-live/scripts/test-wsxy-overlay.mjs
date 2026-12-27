import assert from 'node:assert/strict';
import { overlayBoardSignature, matchesWsxyState } from '../ui/shared/wsxy-tactics.ts';

const board = [{ id: 2, x: 5, y: 6, dn: 1 }, { id: 1, x: 4, y: 7, dn: 3 }];
const state = { round: 9, mySeat: 1, board };
const payload = {
  schema: 'wsxy.overlay-tactics/1', updatedAt: 1, follow: true, status: 'ready',
  round: 9, seat: 1, boardSignature: overlayBoardSignature(board), result: { plans: [] },
};
assert.equal(matchesWsxyState(payload, state), true);
assert.equal(matchesWsxyState(payload, { ...state, round: 10 }), false);
assert.equal(matchesWsxyState(payload, { ...state, mySeat: 2 }), false);
assert.equal(matchesWsxyState(payload, { ...state, board: [{ ...board[0], x: 4 }, board[1]] }), false);
assert.equal(matchesWsxyState({ ...payload, follow: false }, state), false);
assert.equal(matchesWsxyState({ ...payload, boardSignature: undefined }, state), false);
const teammateBoard = [{ id: 10, x: 4, y: 6, dn: 2 }];
const viewing = { ...state, viewingSeat: 2, board: teammateBoard };
const teammate = { ...payload, seat: 2, boardSignature: overlayBoardSignature(teammateBoard) };
assert.equal(matchesWsxyState(teammate, viewing), true, '观战队友时使用队友快照');
assert.equal(matchesWsxyState(payload, viewing), false, '观战时不得展示自己的旧结果');
assert.equal(matchesWsxyState({ ...teammate, seat: 3 }, viewing), false, '别座的结果不能用于当前观战队友');
console.log('WSXY overlay state matching: self/owner/freshness/teammate assertions passed');
const swap = { ...payload, result: { plans: [{ board: [{ uid: 5, fromSlot: 0 }] }] } };
const withBench = { ...state, bench: [{ id: 5, slot: 0 }] };
assert.equal(matchesWsxyState(swap, withBench), true);
assert.equal(matchesWsxyState(swap, { ...state, bench: [{ id: 5, slot: 1 }] }), false);
assert.equal(matchesWsxyState(swap, { ...state, bench: [{ id: 6, slot: 0 }] }), false);
assert.equal(matchesWsxyState(swap, { ...state, bench: [] }), false);
