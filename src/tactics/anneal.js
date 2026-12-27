// Three independent proposal chains. The fixed proposal RNG never touches Live's
// simulation seeds, so the same inputs and iteration budget give the same search.
export const goals = [
  {combat:1, stack:0.1},
  {combat:0.15, stack:2},
  {combat:0.75, stack:1}
];
// When effective bonds are selected, keep the original three chains as a broad
// exploration channel and add one chain driven by the target-aware stack proxy.
// The cheap proxy misses some real layering interactions; replacing the broad
// chains with it can lose good target layouts found by the original sampler.
const targetedGoals = [...goals, {combat:0.15, stack:2, target:true}];
const steps = {quick:600, normal:1600, deep:3600};
const different = (a,b) => a.uid!==b.uid || a.x!==b.x || a.y!==b.y || a.dir!==b.dir;
const distance = (a,b) => a.reduce((n,u,i)=>n+Number(different(u,b[i])),0);
const value = (goal,s) => {
  const stack = goal.target && Number.isFinite(s.targetStack) ? s.targetStack : s.stack;
  return goal.combat*s.combat + goal.stack*stack - 0.4*s.changes;
};

function generator(seed) {
  let state = seed;
  return ()=>{
    state = (Math.imul(state,1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function proposal(board,movable,rules,random) {
  const {index,tiles} = movable[Math.floor(random()*movable.length)];
  const u = board[index];
  const next = board.slice();
  const turn = ()=>(u.dir + 1 + Math.floor(random()*3))%4;
  const action = random();
  if (action < 0.25 || !tiles.length) {
    next[index] = {...u,dir:turn()};
    return next;
  }
  const {x,y} = tiles[Math.floor(random()*tiles.length)];
  const other = board.findIndex(p=>p.x===x && p.y===y);
  if (other>=0) {
    const peer = board[other];
    if (rules.fixed.has(peer.uid) || !rules.cells.get(peer.uid).has(u.x+','+u.y)) return null;
    next[other] = {...peer,x:u.x,y:u.y};
  }
  next[index] = {...u,x,y,dir:action<0.55 ? turn() : u.dir};
  return next;
}

// Round-robin the three objectives. After each leader, try a small edit before
// filling the rest with distinct layouts rather than nearly identical turns.
function shortlist(pool,original,limit) {
  const objectives = Number.isFinite(original.targetStack) ? targetedGoals : goals;
  const changed = pool.some(row=>row.stack !== original.stack ||
    (Number.isFinite(original.targetStack) && row.targetStack !== original.targetStack));
  const activeObjectives = changed ? objectives : objectives.slice(0,1);
  const ranked = activeObjectives.map(goal=>pool.toSorted((a,b)=>value(goal,b)-value(goal,a) || a.changes-b.changes));
  const choices = [];
  for (const [i,rows] of ranked.entries()) {
    const leader = rows[0];
    if (leader && value(activeObjectives[i],leader)>value(activeObjectives[i],original) && !choices.includes(leader.board)) {
      choices.push(leader.board);
    }
  }
  const leaders = choices.length;
  for (const rows of ranked) {
    const small = rows.find(row=>row.changes<=2 && !choices.includes(row.board));
    if (small && choices.length<limit) choices.push(small.board);
  }
  const separation = Math.min(3,Math.ceil((pool[0]?.board.length || 1)/3));
  for (const gap of [separation,1]) {
    const queues = ranked.map(rows=>rows.values());
    while (choices.length < limit) {
      const count = choices.length;
      for (const queue of queues) {
        if (choices.length === limit) break;
        for (const row of queue) {
          if (gap===1 ? !choices.includes(row.board) : choices.every(old=>distance(old,row.board)>=gap)) {
            choices.push(row.board);
            break;
          }
        }
      }
      if (count === choices.length) break;
    }
  }
  return {boards:choices,leaders};
}

export async function anneal({board,legal,rules,profile,score,signature,limit,signal}) {
  const movable = [];
  for (const [index,u] of board.entries()) {
    if (rules.fixed.has(u.uid)) continue;
    const tiles = legal.get(u.uid).filter(p=>!rules.blocked.has(p.x+','+p.y) && (p.x!==u.x || p.y!==u.y));
    movable.push({index,tiles});
  }
  if (!movable.length) return {boards:[],leaders:0,iterations:0,scored:0};
  const cache = new Map();
  const measure = candidate=>{
    const key = signature(candidate);
    if (!cache.has(key)) cache.set(key,{...score(candidate),board:candidate,changes:distance(board,candidate)});
    return cache.get(key);
  };
  const original = measure(board);
  let iterations = 0;
  const searchGoals = Number.isFinite(original.targetStack) ? targetedGoals : goals;
  for (const [index,goal] of searchGoals.entries()) {
    const random = generator(1729 + index*1009);
    let current = original;
    const budget = steps[profile];
    for (let i=0; i<budget; i++) {
      // Yield to the worker's IPC queue, including when most units are locked.
      if (++iterations % 256 === 0) {
        await new Promise(resolve=>setTimeout(resolve,0));
        signal?.throwIfAborted();
      }
      const candidate = proposal(current.board,movable,rules,random);
      if (!candidate) continue;
      const next = measure(candidate);
      const delta = value(goal,next) - value(goal,current);
      const temperature = 5 * Math.pow(0.02,i/budget);
      if (delta>=0 || random()<Math.exp(delta/temperature)) current = next;
    }
  }
  const pool = [...cache.values()].filter(s=>s.changes>0);
  return {...shortlist(pool,original,limit),iterations,scored:pool.length};
}
