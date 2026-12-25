// Operator traits that hand out equipment are stored as garrison text in the version data.
// Build the possible equipment -> provider relation from that source rather than duplicating
// a hand-written list that would drift when the game data changes.
function plain(value) {
  return String(value || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

// 追踪提醒先不接入酒神的随机装备池：他会在休整期随机获得当前等级以内
// 的任意装备，作为来源展示会让告警范围过宽。仅排除来源，其他干员和
// 货架装备的直接命中不受影响；以后需要恢复时从这里移除。
const TRACKING_IGNORED_OPERATORS = new Set(['酒神']);

export function buildEquipmentSources(raw, level, catalog) {
  if (!raw?.garrisons || !raw?.chess || !raw?.items) return [];
  const pool = (Array.isArray(catalog) ? catalog : Object.values(raw.items)
    .filter(item => item && !item.isGolden)
    .map(item => ({ name:item.name, tier:item.tier })))
    .filter(item => typeof item?.name === 'string' && item.name && !item.golden);
  const names = [...new Set(pool.map(item => item.name))].sort((a, b) => b.length - a.length);
  const byOperator = new Map();
  for (const chess of Object.values(raw.chess)) {
    if (!chess || chess.isGolden || chess.isHidden || !chess.visible) continue;
    if (TRACKING_IGNORED_OPERATORS.has(chess.name)) continue;
    for (const garrisonId of chess.garrisonIds || []) {
      const desc = raw.garrisons[garrisonId]?.desc || '';
      if (!desc) continue;
      const items = new Set(names.filter(name => desc.includes(name)));
      if (/随机装备/.test(desc) && Number.isFinite(level)) {
        for (const item of pool) if (Number.isFinite(item.tier) && item.tier <= level) items.add(item.name);
      }
      // 「特殊维式重锤」 is a category in the trait text, not an item name. It can
      // include the named upgraded hammer variants (e.g. 坚固/加速/…维式重锤).
      if (desc.includes('特殊维式重锤')) {
        for (const name of names) if (name.includes('维式重锤')) items.add(name);
      }
      if (desc.includes('终极维式重锤')) items.add('终极维式重锤');
      if (!items.size) continue;
      const prev = byOperator.get(chess.name) || { operator:chess.name, items:new Set(), reasons:new Set() };
      for (const item of items) prev.items.add(item);
      prev.reasons.add(plain(desc));
      byOperator.set(chess.name, prev);
    }
  }
  return [...byOperator.values()].map(source => ({
    operator:source.operator, items:[...source.items].sort(), reasons:[...source.reasons],
  })).sort((a, b) => a.operator.localeCompare(b.operator, 'zh-CN'));
}

/** Renderer-side matching helper kept here for unit tests; the TS overlay mirrors this rule. */
export function trackedShopHits(tracked, shop, sources = []) {
  const wanted = new Set(Array.isArray(tracked) ? tracked.filter(name => typeof name === 'string') : []);
  if (!wanted.size) return [];
  const hits = [];
  for (const s of shop || []) {
    if (!s || s.sold || !Number.isInteger(s.i) || typeof s.n !== 'string') continue;
    if (s.kind !== 'char' && wanted.has(s.n)) {
      hits.push({ slot:s.i + 1, shopName:s.n, equipment:s.n, via:'shelf' });
    }
    if (s.kind === 'char') {
      for (const source of sources) {
        if (source.operator !== s.n) continue;
        for (const equipment of source.items) {
          if (wanted.has(equipment)) {
            hits.push({ slot:s.i + 1, shopName:s.n, equipment, via:'operator',
              operator:source.operator, reasons:source.reasons || [] });
          }
        }
      }
    }
  }
  return hits;
}
