import {goals} from './anneal.js';

const cell = p=>p.x+','+p.y;
const budgets = {
  quick:[3],
  normal:[5,3],
  deep:[8,6,4]
};

// Pick distinct lineups in objective order. Keep the best pose for each
// objective independently, so a good firing line cannot crowd out stacking.
function shortlist(ranked,limit) {
  const seen = new Set(), boards = [];
  const queues = ranked.map(rows=>rows.sort((a,b)=>b.value-a.value).values());
  while (boards.length<limit) {
    const before = boards.length;
    for (const queue of queues) {
      for (const {board,key} of queue) {
        if (seen.has(key)) continue;
        seen.add(key);
        boards.push(board);
        break;
      }
      if (boards.length===limit) return boards;
    }
    if (boards.length===before) break;
  }
  return boards;
}

// Bounded beam over swaps, with one original index per substitution. Every
// expansion tries the incoming operator's legal vacant tiles and four facings.
export async function substitutions({board,bench,full,legal,rules,profile,scoreRoster,signal}) {
  const result = [];
  let beam = [board], expansions = 0;
  for (const limit of budgets[profile]) {
    const ranked = goals.map(()=>[]);
    for (const team of beam) {
      const present = new Set(team.map(p=>p.uid));
      const occupied = new Set(team.map(cell));
      for (const {uid,name,slot} of bench) {
        if (present.has(uid) || rules.fixed.has(uid)) continue;
        const options = legal.get(uid);
        if (!options?.length) continue;
        const vacant = options.filter(p=>!occupied.has(cell(p)) && !rules.blocked.has(cell(p)));
        for (const [i,old] of team.entries()) {
          if (old.uid!==board[i].uid || rules.fixed.has(old.uid)) continue;
          // With no free bench slot, a direct exchange must be legal before
          // repositioning. With room we can withdraw first, then deploy.
          const direct = rules.cells.get(uid).has(cell(old));
          if (!direct && (full || !vacant.length)) continue;
          if (++expansions % 16===0) {
            await new Promise(resolve=>setTimeout(resolve,0));
            signal?.throwIfAborted();
          }
          const next = team.slice();
          const unit = {uid,name,fromSlot:slot};
          const tiles = direct ? [old,...vacant] : vacant;
          next[i] = {...unit,x:tiles[0].x,y:tiles[0].y,dir:old.dir};
          const score = scoreRoster?.(next);
          const key = next.map(p=>p.uid).sort((a,b)=>a-b).join(',');
          const best = goals.map(()=>({value:-Infinity,key}));
          for (const {x,y} of score ? tiles : tiles.slice(0,1)) {
            for (let d=0; d<(score?4:1); d++) {
              next[i] = {...unit,x,y,dir:(old.dir+d)%4};
              const {combat,stack} = score ? score(next) : {combat:0,stack:0};
              for (const [j,g] of goals.entries()) {
                const value = combat*g.combat + stack*g.stack;
                if (value>best[j].value) best[j] = {value,key,board:next.slice()};
              }
            }
          }
          for (const [j,row] of best.entries()) if (row.board) ranked[j].push(row);
        }
      }
    }
    const chosen = shortlist(ranked,limit);
    if (!chosen.length) break;
    result.push(...chosen);
    beam = chosen.slice(0,goals.length);
  }
  return result;
}
