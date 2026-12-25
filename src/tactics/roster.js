import {gameDataWithSnapshotBonds} from './round-layers.js';

// Compact layouts keep the original board order. A new UID at index i replaces
// exactly that operator, even if later position searches move either tile.
export function placeRoster(snapshot, layout) {
  if (layout.length!==snapshot.board.length) throw Error('换人前后部署人数不一致');
  const reserves = new Map((snapshot.bench || []).map(u=>[u.uid,u]));
  const returns = new Map();
  const board = layout.map(({uid,x,y,dir},i)=>{
    const old = snapshot.board[i];
    if (old.uid===uid) return {...old,x,y,dir};
    const incoming = reserves.get(uid);
    if (!incoming || returns.has(uid)) throw Error('换人方案包含未知或重复的备战干员');
    const {slot,...unit} = incoming;
    returns.set(uid,{...old,slot,x:incoming.x,y:incoming.y,dir:incoming.dir});
    return {...unit,x,y,dir};
  });
  if (!returns.size) return {...snapshot,board};
  return {...snapshot,board,bench:snapshot.bench.map(u=>returns.get(u.uid) ?? u)};
}

export function validBench(snapshot, capacity, raw) {
  const ids = new Set(snapshot.board.map(u=>u.uid)), slots = new Set();
  for (const u of snapshot.bench) {
    if (!Number.isSafeInteger(u.uid) || ids.has(u.uid) || !Number.isInteger(u.slot) ||
        slots.has(u.slot) || u.slot<0 || u.slot>=capacity || !Object.hasOwn(raw.chess,u.chessId) ||
        !(u.items || []).every(id=>raw.items[id]?.itemType==='EQUIP')) return false;
    ids.add(u.uid);
    slots.add(u.slot);
  }
  return true;
}

// Live's spec builder normally trusts the observed bond strip. A substitution
// changes that strip, including hand-counted bonds and elite/deputy thresholds.
export function rosterBonds(runtime, gd, snapshot) {
  const {computeBonds,pieceBonds} = runtime.roundLayerSupport;
  const view = gameDataWithSnapshotBonds(runtime.ctx.ds,gd,snapshot);
  const pieces = new Map([...snapshot.board,...snapshot.bench].map(u=>[u.uid,{
    uid:u.uid,kind:'chess',id:u.chessId,items:(u.items || []).map(id=>({id}))
  }]));
  const layers = Object.fromEntries(snapshot.bonds.map(b=>[b.id,b.layers]));
  const piece = u=>pieces.get(u.uid);
  return {
    members:uid=>pieceBonds(view,pieces.get(uid)),
    compute:({board,bench})=>computeBonds(view,{board:board.map(piece),hand:bench.map(piece),layers})
  };
}
