// Cheap, position-dependent proxies for candidate generation only. Never publish these
// numbers as leaks/layers, feed them to rankLayouts, or run battle hooks in this loop.
const cap = (x, maximum) => Math.max(0,Math.min(x,maximum));
const activeCount = (ids, active) => ids.filter(id=>active.has(id)).length;
const split = ids => ids ? ids.split(',') : [];

function traitsOf(def, active, raw, bonds, compareRosters, targetSet) {
  const traits = [];
  const targetedCount = ids => activeCount(targetSet ? ids.filter(id=>targetSet.has(id)) : ids, active);
  const keys = def.raw.garrisonIds || [];
  for (const key of keys) {
    const g = raw.garrisons?.[key];
    if (!g) continue;
    const {bb={},bbStr:s={}} = g;
    const event = s.garrison_event_key;
    const recipients = s.bond_type === 'bond_self' ? bonds : split(s.bond_id);
    const n = targetedCount(recipients);
    const step = bb.bond_add_count || 1;
    const limit = bb.max_add_count_per_battle || Infinity;
    const gain = opportunities => n * Math.min(limit,opportunities*step);
    if (g.effectKey === 'SERVER_ADD_BOND_POSITION' || g.effectKey === 'SERVER_ADD_BOND_POSITION_COUNT_SELL_PRICE') {
      traits.push((p,at)=>{
        const neighbor = at.get(s.dir === 'behind' ? p.back : p.front);
        const gainOf = unit=>(targetSet ? unit.targetActive : unit.active) * (bb.multi ? bb.multi*unit.price : bb.count);
        return (compareRosters ? gainOf(p.unit) : 0) + (neighbor ? gainOf(neighbor.unit) : 0);
      });
    } else if (compareRosters && g.effectKey==='SERVER_ADD_BOND' &&
        ['SERVER_PREP_FIN','SERVER_PREP_START'].includes(g.eventType) && s.conditionkey==='character_target_inboard') {
      const amount = targetedCount(split(s.bond))*bb.count;
      traits.push(()=>amount);
    } else if (s.add_method === 'same_row') {
      const per = targetedCount(split(s.bond)) * bb.multi;
      traits.push((p,at,team)=>per * team.filter(q=>q.row===p.row).length);
    } else if (s.give_garrison_id) {
      const gift = raw.garrisons[s.give_garrison_id];
      if (gift?.bbStr?.garrison_event_key === 'gar_event_useskill') {
        traits.push((p,at)=>{
          const target = at.get(p.front)?.unit;
          const count = targetSet ? target?.targetActive : target?.active;
          return target?.casts ? count * (gift.bb?.bond_add_count || 1) : 0;
        });
      }
    } else if (n && g.effectType === 'ADD_BOND') {
      if (event === 'gar_event_onstart_inrange') {
        traits.push((p,at,team)=>gain(team.filter(q=>p.range.has(q.cell)).length));
      } else if (event === 'gar_event_enemykilled_inrange') {
        traits.push(p=>gain(p.contact / (bb.kill_count || 1)));
      } else if (event === 'gar_event_useskill') {
        traits.push(p=>gain(Math.min(2,p.contact)));
      } else if (event === 'gar_event_selfdead') {
        traits.push((p,at,team,fronts)=>fronts.has(p.cell) ? gain(1) : 0);
      }
    }
  }
  return traits;
}

function describeUnit({def,fields}, items, active, raw, compareRosters, targetSet) {
  const {stats,attackKind,dmgType} = def;
  const bonds = fields.bondList?.length ? fields.bondList : def.bonds;
  const healer = attackKind === 'heal' || dmgType === 'heal';
  const damage = !healer && attackKind !== 'none';
  const power = cap(stats.atk * stats.aspd / (100 * Math.max(0.25,stats.bat) * 400),3);
  const itemBlock = items.flatMap(id=>raw.items[id]?.buffs || [])
    .reduce((n,b)=>n+(b.bb?.block_cnt ?? b.bb?.block_cnt_cell ?? 0),0);
  const activeCountForUnit = activeCount(bonds,active);
  const targetActive = targetSet ? activeCount(bonds.filter(id=>targetSet.has(id)),active) : activeCountForUnit;
  const traits = traitsOf(def,active,raw,bonds,compareRosters,null);
  const targetTraits = targetSet ? traitsOf(def,active,raw,bonds,compareRosters,targetSet) : traits;
  return {
    def, healer, power:damage ? power : 0, antiAir:damage && def.canHitFly,
    hold:cap(stats.maxHp/3000 + stats.def/900,3), block:stats.blockCnt + itemBlock,
    tier:def.tier, price:def.raw.sellPrice || 1, casts:!!def.skill && def.skill.skillType !== 'PASSIVE',
    devour:active.has('egirShip') && bonds.includes('egirShip'),
    active:activeCountForUnit, targetActive, traits, targetTraits
  };
}

// Cache one range per (unit, tile, direction). A position can be visited in many
// different layouts, but contact opportunity and line-of-fire only depend on geometry.
export function createTacticalScore({lanes,cols,offset,map,geometry,loadouts,player,raw,compareRosters=false,targetBonds=[]}) {
  const active = new Set(Object.keys(player.bonds).filter(id=>
    player.bonds[id].active && !raw.bonds?.[id]?.noStack));
  const targetSet = targetBonds.length ? new Set(targetBonds) : null;
  const items = new Map(player.units.map(u=>[u.uid,u.items ?? []]));
  // Active tiers and accumulated layers change only when the lineup changes.
  const synergy = compareRosters ? Object.values(player.bonds).reduce((sum,b)=>
    sum + (b.active ? 2*b.tier + cap(b.layers/25,3) : 0),0) : 0;
  const directions = [cols,1,-cols,-1];
  const resolve = loadouts.map(({uid,def,fields})=>{
    const unit = describeUnit({def,fields},items.get(uid) ?? [],active,raw,compareRosters,targetSet);
    const cache = new Map();
    return pos=>{
      const row = pos.x+offset, cell = row*cols+pos.y;
      const key = cell*4+pos.dir;
      if (cache.has(key)) return cache.get(key);
      const dir = geometry.directions[pos.dir];
      const range = new Set(geometry.rangeKeys(def.rangeGrid,row,pos.y,dir));
      const skill = new Set(geometry.rangeKeys(def.skill?.rangeGrid,row,pos.y,dir));
      let contact = 0;
      const coverage = lanes.map(lane=>{
        let reach = 0, hits = 0;
        for (const tile of lane.cells) {
          if (range.has(tile)) { reach++; hits++; }
          else if (skill.has(tile)) reach += 0.3;
        }
        contact += lane.count * hits / lane.cells.length;
        return reach;
      });
      const block = map.get(row+','+pos.y) === 'melee' ? unit.block : 0;
      const pose = {cell,row,unit,block,range,coverage,contact,
        front:cell+directions[pos.dir],back:cell-directions[pos.dir]};
      cache.set(key,pose);
      return pose;
    };
  });

  return board=>{
    const team = board.map((pos,i)=>resolve[i](pos));
    const at = new Map(team.map(p=>[p.cell,p]));
    const fronts = new Set();
    let combat = synergy, stack = 0, targetStack = 0;
    for (const [i,lane] of lanes.entries()) {
      const path = lane.cells;
      const first = lane.flying ? -1 : path.findIndex(tile=>at.get(tile)?.block >= lane.demand);
      const hold = first >= 0 ? at.get(path[first]) : null;
      let score = 0, fire = 0, healers = 0;
      if (hold) {
        fronts.add(hold.cell);
        score += 10 + 5*hold.unit.hold + 2*Math.min(hold.block,4);
        const backup = path.slice(first+1,first+3).some(k=>at.get(k)?.block >= lane.demand);
        if (backup) score += 5;
      }
      for (const p of team) {
        if (hold && p.unit.healer && p.range.has(hold.cell)) healers++;
        if (!p.unit.power || (lane.flying && !p.unit.antiAir)) continue;
        let exposure = p.coverage[i];
        if (hold) {
          // Enemies bunch up just before the front line. Facing away loses this bonus.
          if (p.range.has(hold.cell)) exposure += 3;
          if (p.range.has(path[first-1])) exposure += 1.5;
          if (p.range.has(path[first-2])) exposure += 0.75;
        } else if (p.range.has(path.at(-2))) exposure += 1;
        fire += p.unit.power * exposure;
      }
      if (healers) score += 9 + Math.min(healers-1,2);
      // Diminishing returns prevent a crowded lane swallowing the other lane's budget.
      score += 10 * Math.sqrt(fire);
      if (lane.flying && !fire) score -= 35;
      combat += lane.weight * score;
    }
    const marked = new Set();
    for (const p of team) {
      for (const trait of p.unit.traits) stack += trait(p,at,team,fronts);
      if (targetSet) for (const trait of p.unit.targetTraits) targetStack += trait(p,at,team,fronts);
      const target = at.get(p.front);
      if (p.unit.devour && target && !marked.has(target)) {
        marked.add(target);
        stack += target.unit.tier;
        if (targetSet?.has('egirShip')) targetStack += target.unit.tier;
        // The victim may be knocked out at battle start. Leave inheritance and revives to Live.
        if (fronts.has(target.cell) || target.unit.healer) combat -= 6;
      }
    }
    return targetSet ? {combat,stack,targetStack} : {combat,stack};
  };
}
