// Results are either forced by a rule, conditional on an exhaustive pool, or open.
// A revealed offer is deliberately never read by the forecasting entry point.
export const effects = [
  '简易通讯机', '拟态物质', '三连发现', '信标', '人事部记录',
  '投机骰子', '一次性促销券', '寻呼模块', '驮兽储蓄罐', '紧急调度券'
];
export const upgrades = new Set(['简易通讯机', '一次性促销券', '驮兽储蓄罐', '紧急调度券']);
export function effectName(name) {
  return ['驼兽储存罐', '驮兽储存罐', '驼兽储蓄罐'].includes(name) ? '驮兽储蓄罐' : name;
}
const group = (label, values, take, repeat = false) => ({ label, values, take, repeat });
const names = rows => [...new Set(rows.map(x => x.name))];
const copyKey = unit => unit.baseId || unit.id;
const unknown = reason => ({ status: 'missing', reason, groups: [] });
const blocked = reason => ({ status: 'blocked', reason, groups: [] });
const fixed = (values, reason) => ({ status: 'certain', reason, values, groups: [] });
const pool = (groups, reason, extra = {}) => ({ status: 'open', groups, reason, ...extra });
const only = (values, reason, context) => ({
  status: context.stockVerified ? 'certain' : 'conditional', values, groups: [], reason
});
const candidatesByTier = (cards, tier, take) => {
  const groups = [];
  for (let t = tier; t > 0 && take; --t) {
    const list = names(cards.filter(c => c.tier === t));
    if (!list.length) continue;
    const n = Math.min(take, list.length);
    groups.push(group(t + ' 阶' + (t === tier ? '' : '补位'), list, n));
    take -= n;
  }
  return groups;
};
function pickWindow(groups, rule, ctx) {
  if (!groups.length) return unknown('未识别到符合条件的候选');
  if (ctx.rosterKnown && groups.every(g => g.values.length === g.take)) {
    return only(groups.flatMap(g => g.values), rule + '，选项集合唯一，顺序未知', ctx);
  }
  const included = ctx.rosterKnown
    ? groups.filter(g => g.take === g.values.length).flatMap(g => g.values) : [];
  return pool(groups, rule, { included });
}
// Count physical slots first. Each unordered pair of distinct slots has equal weight.
function dispatchDistribution(list, n) {
  const counts = new Map();
  for (const name of list) counts.set(name, (counts.get(name) ?? 0) + 1);
  const names = [...counts.keys()];
  const chooseTwo = k => k * (k - 1) / 2;
  const total = n === 1 ? list.length : chooseTwo(list.length);
  const odds = names.map(name => {
    const other = list.length - counts.get(name);
    return { name, chance: 1 - (n === 1 ? other : chooseTwo(other)) / total };
  });
  const pairs = [];
  if (n === 2) {
    for (const [i, a] of names.entries()) {
      for (const b of names.slice(i)) {
        const ways = a === b ? chooseTwo(counts.get(a)) : counts.get(a) * counts.get(b);
        if (ways) pairs.push({ values: [a, b], ways, total, chance: ways / total });
      }
    }
    pairs.sort((a,b) => b.ways - a.ways);
  }
  return { odds, pairs, included: odds.filter(o => o.chance === 1).map(o => o.name) };
}

function beaconGift(target, teammates) {
  if (!teammates?.length) return '';
  const alive = teammates.filter(t => t.hp !== 0);
  if (!alive.length) return '';
  if (!target.bonds.length || alive.some(t => t.hp == null ||
      target.bonds.some(b => !Number.isInteger(t.counts?.[b])))) return '队友盟约数据不全，赠送对象未知';
  const ranked = alive.map(t => ({
    seat: t.seat,
    score: target.bonds.reduce((sum, b) => sum + t.counts[b], 0)
  })).sort((a,b) => b.score - a.score);
  const ties = ranked.filter(t => t.score === ranked[0].score).map(t => t.seat + 'P');
  return '按当前盟约人数估计，下轮赠予 ' + ties.join(' / ') + (ties.length > 1 ? ' 中的随机一人' : '');
}

export function forecast(item, ctx, uid, advanced = false) {
  const name = effectName(item);
  if (!effects.includes(name)) throw Error('未注册的随机效果');
  const gold = advanced && upgrades.has(name);
  const count = gold ? 2 : 1;
  const target = ctx.units.find(u => u.uid === uid);
  const level = ctx.level;
  const tier = target?.tier;
  const first = target?.bonds[0];
  const eligible = ctx.cards.filter(c => c.stock !== 0);
  const unlocked = eligible.filter(c => c.tier <= level);
  const same = first ? unlocked.filter(c => c.bonds.includes(first)) : [];
  const requiresCarrier = ['简易通讯机','拟态物质','信标','人事部记录','寻呼模块'].includes(name);
  if (requiresCarrier && !target) return unknown('请选择本局的目标干员');
  if (['简易通讯机','人事部记录','寻呼模块'].includes(name) && !first) return unknown('目标干员的第一盟约未知');
  if (['简易通讯机','三连发现','人事部记录','一次性促销券','寻呼模块','投机骰子'].includes(name)
      && (!Number.isInteger(level) || level < 1 || level > 6)) return unknown('调度中心等级未知');
  if (['信标','拟态物质'].includes(name) && !tier) return unknown('干员等阶未知');

  switch (name) {
    case '简易通讯机': {
      const rest = same.filter(c => copyKey(c) !== copyKey(target) && !(c.charId && c.charId === target.charId));
      if (!rest.length && !ctx.rosterKnown) return unknown('可招募名单不全，无法判定是否回退同名');
      const list = rest.length ? names(rest) : [target.name];
      const rule = rest.length ? '同第一盟约，优先其他干员，获得 ' + count + ' 名' : '无其他同盟约候选，回退同名';
      if (ctx.rosterKnown && list.length === 1 &&
          (count === 1 || !rest.length || rest[0].stock >= 2)) {
        return only(Array(count).fill(list[0]), rule, ctx);
      }
      return pool([group('招募', list, count, true)], rule + (gold ? '，第二次受剩余库存影响' : ''));
    }
    case '拟态物质': {
      const owned = ctx.units.filter(u => copyKey(u) === copyKey(target) && !u.elite).length;
      if (owned >= 2) return fixed([target.name], '已有 ' + owned + ' 名同名初始干员，补一名初始干员');
      const list = names(ctx.cards.filter(c => c.tier === tier));
      if (ctx.rosterKnown && list.length === 1) return only(list, '同阶池内只有一人', ctx);
      return list.length ? pool([group('同阶', list, 1)], '初始副本不足两名，从 ' + tier + ' 阶随机获得一名') : unknown('同阶名单缺失');
    }
    case '三连发现': {
      const rule = ctx.reward ?? { tierOffset: 1, count: 3, maxTier: 6 };
      const t = Math.min(rule.maxTier, level + rule.tierOffset);
      return pickWindow(candidatesByTier(eligible, t, rule.count), t + ' 阶优先，至多 ' + rule.count + ' 选 1，缺额按低阶补位', ctx);
    }
    case '信标': {
      if (target.diy) return blocked('自选干员不能使用信标');
      const result = pickWindow(candidatesByTier(eligible, tier, 2), '消耗目标干员，同阶优先，至多 2 选 1', ctx);
      return { ...result, gift: beaconGift(target, ctx.teammates) };
    }
    case '人事部记录': {
      const available = ctx.items.filter(x => x.tier <= level && x.stock !== 0);
      const slots = ctx.slots;
      if (!slots?.chess) return unknown('当前模式货架数量未知');
      const primary = names(same);
      const others = names(unlocked).filter(n => !primary.includes(n));
      const groups = [];
      if (primary.length) groups.push(group('第一盟约优先', primary, Math.min(slots.chess, primary.length)));
      const extra = slots.chess - Math.min(slots.chess, primary.length);
      if (others.length) groups.push(group('普通补位（优先池不足时）', others, Math.min(others.length, extra)));
      if (extra > others.length && unlocked.length) groups.push(group('重复补位', names(unlocked), extra - others.length, true));
      if (slots.item && available.length) groups.push(group('装备', names(available), slots.item, true));
      return groups.length ? pool(groups, '刷新 ' + slots.chess + ' 个干员位和 ' + slots.item + ' 个装备位，含冻结位，实战可能重复或出现普通补位') : unknown('缺少刷新候选');
    }
    case '投机骰子': {
      const list = [...new Set(ctx.commands || [])];
      if (!list.length) return unknown('没有可验证的替换指令池');
      return pool([group('替换指令', list, Math.min(3, list.length))], '按当前指令链及解锁条件估算，至多 3 选 1');
    }
    case '一次性促销券': {
      const list = names(ctx.items.filter(x => x.tier <= level && x.stock !== 0));
      if (!list.length) return unknown('缺少可用装备池');
      const n = Math.min(list.length, 3 * count);
      const rule = '不超过 ' + level + ' 阶，' + n + ' 选 ' + Math.min(count, n);
      if (list.length === n && ctx.itemPoolKnown) return only(list, rule + '，选项集合唯一', ctx);
      return pool([group('可选装备', list, n)], rule);
    }
    case '寻呼模块': {
      const list = names(same);
      if (list.length === 0) return unknown('未识别同第一盟约的候选');
      return pickWindow([group('第一盟约', list, Math.min(3, list.length))], '包含符合等级的自身，至多 3 选 1', ctx);
    }
    case '驮兽储蓄罐': {
      const amounts = Array.from({ length: 5 * count + 1 }, (_, i) => String(i + count));
      return pool([group('资金', amounts, 1)], '随机增加 ' + count + ' 至 ' + count * 6 + ' 资金，分布未知');
    }
    case '紧急调度券': {
      if (!ctx.shop || ctx.offerOpen) return unknown('缺少普通商店快照或正在选择奖励');
      const slots = ctx.shop.filter(x => x.kind === 'char' && !x.sold && x.n);
      if (!slots.length) return blocked('商店当前没有可获取的干员');
      const list = slots.map(x => x.n);
      const n = Math.min(list.length, count);
      if (list.length === n || new Set(list).size === 1) return only(list.slice(0,n), '按当前货架可获得的干员，须有库存', ctx);
      const { odds, pairs, included } = dispatchDistribution(list, n);
      return pool([group('货架干员', list, n)], '假设库存充足，按未售干员格等概率不放回抽取 ' + n + ' 名，同名各占一格', { odds, pairs, included });
    }
  }
}

// One explicit hypothetical example. It never contributes to training, observed results or certainty.
export function exampleDraw(result, random = Math.random) {
  return result.groups.flatMap(({ values, take, repeat }) => {
    const remaining = values.slice(), draw = [];
    for (let n = 0; n < take && remaining.length; n++) {
      const index = Math.floor(random() * remaining.length);
      draw.push(remaining[index]);
      if (!repeat) remaining.splice(index, 1);
    }
    return draw;
  });
}

// Compare all visible carriers before the user spends the item.
export function narrowTargets(ctx, advanced=false) {
  const results=[];
  for (const name of ['拟态物质','简易通讯机','寻呼模块','信标']) {
    const seen=new Set();
    for (const unit of ctx.units) {
      const res=forecast(name,ctx,unit.uid,advanced);
      if (!res.values?.length) continue;
      const key=JSON.stringify([unit.name,unit.elite,res.values]);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push({name,uid:unit.uid,carrier:unit.name,status:res.status,values:res.values});
    }
  }
  return results;
}
