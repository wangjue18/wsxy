// Geometry comes from the same trusted Live installation and BattleSpec as the simulation.
// Use absolute simulator tile keys throughout. Only the adapter converts Live board coordinates.
export async function loadGeometry(fromSim) {
  const [grid, data, targeting, directions] = await Promise.all([
    fromSim('server/sim/grid.js'), fromSim('server/sim/simdata.js'),
    fromSim('server/sim/targeting.js'), fromSim('server/sim/dir.js')
  ]);
  return {
    Grid:grid.Grid, line:grid.bresenhamTiles, normalize:data.normalizeRoute,
    rangeKeys:targeting.absoluteRangeKeys, directions:directions.DIRS
  };
}

function trace(grid, line, route, start, flying) {
  const {r0,r1,c0,c1} = grid.rect;
  const clamp = ([r,c]) => [Math.max(r0, Math.min(r1, Math.round(r))), Math.max(c0, Math.min(c1, Math.round(c)))];
  const key = ([r,c]) => r * grid.cols + c;
  let pos = clamp(start);
  const path = [key(pos)];
  let hidden = false;
  for (const cp of [...route.checkpoints, {type:'MOVE',pos:route.end}]) {
    if (cp.type === 'DISAPPEAR') hidden = true;
    if (cp.type !== 'MOVE' && cp.type !== 'APPEAR') continue;
    const target = clamp(cp.pos);
    if (cp.type === 'APPEAR') {
      hidden = false;
      path.push(key(target));
    } else if (!hidden) {
      const leg = flying ? line(pos,target) : grid.findPath(...pos,...target)
        ?? grid.findPath(...pos,...target,{ignoreObstacles:true});
      if (!leg) return null;
      for (let i=1; i<leg.length; i++) path.push(key(leg[i]));
    }
    pos = target;
  }
  return path;
}

export function waveLanes(spec, ds, {Grid, line, normalize}) {
  const stage = ds.getStage(spec.stageId);
  if (!stage || !spec.rect) return null;
  const grid = new Grid(stage,spec.rect);
  const overrides = spec.players[0].deviceOverrides || {};
  for (const device of stage.devices) {
    const {row,col,role,raw} = device;
    const active = raw.alias != null && Object.hasOwn(overrides,raw.alias)
      ? overrides[raw.alias] : raw.active ?? !device.hidden;
    if (!active || !grid.inRect(row,col)) continue;
    if (role === 'crate') grid.setObstacle(row,col,true,'crate');
    if (role === 'mound' || role === 'platform') grid.setObstacle(row,col,true);
  }
  const grouped = new Map();
  for (const spawn of spec.spawns) {
    const route = normalize(spawn.route ?? spec.routes[spawn.routeIndex ?? 0]);
    const start = spawn.pos ?? route?.start;
    if (!start || !route?.end) return null;
    const enemy = ds.getEnemy(spawn.enemyKey);
    const flying = (enemy?.motion ?? route.motion) === 'FLY';
    const override = spec.enemyOverrides?.[spawn.enemyKey]?.stats?.blockCnt;
    const demand = flying ? 0 : Math.max(1,override ?? enemy?.blockCnt ?? 1);
    const cells = trace(grid,line,route,start,flying);
    if (!cells?.length) return null;
    // A wave can reuse one lane for dozens of actions. Equal path and block demand
    // share the geometry but retain the full spawn count, including extra waves.
    const id = demand + ':' + cells.join(',');
    const lane = grouped.get(id) ?? {cells,flying,demand,count:0};
    lane.count += spawn.count ?? 1;
    grouped.set(id,lane);
  }
  const lanes = [...grouped.values()];
  const total = lanes.reduce((n,lane)=>n+lane.count,0);
  if (!total) return null;
  for (const lane of lanes) lane.weight = lane.count / total;
  return {lanes,cols:grid.cols};
}
