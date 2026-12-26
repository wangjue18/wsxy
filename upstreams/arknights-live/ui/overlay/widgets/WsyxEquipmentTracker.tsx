import { useEffect, useState } from 'preact/hooks';
import type { WsyxTacticsIntel } from '@shared/wsyx-tactics';

const TRACK_KEY = 'wsyx.overlay.trackedEquipment';
const MAX_TRACKED = 32;

interface EquipmentHit {
  slot: number;
  shopName: string;
  equipment: string;
  via: 'shelf' | 'operator';
  operator?: string;
  reason: string;
}

function loadTracked(): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TRACK_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((x): x is string => typeof x === 'string' && !!x))].slice(0, MAX_TRACKED);
  } catch { return []; }
}

function trackedHits(tracked: string[], intel: WsyxTacticsIntel): EquipmentHit[] {
  const wanted = new Set(tracked);
  if (!wanted.size) return [];
  const hits: EquipmentHit[] = [];
  for (const s of intel.shop || []) {
    if (s.sold || !Number.isInteger(s.i) || !s.n) continue;
    if (s.kind !== 'char' && wanted.has(s.n)) {
      hits.push({ slot: s.i + 1, shopName: s.n, equipment: s.n, via: 'shelf', reason: '当前商店在售' });
    }
    if (s.kind === 'char') {
      for (const source of intel.equipmentSources || []) {
        if (source.operator !== s.n) continue;
        for (const equipment of source.items) {
          if (!wanted.has(equipment)) continue;
          hits.push({ slot: s.i + 1, shopName: s.n, equipment, via: 'operator', operator: source.operator,
            reason: source.reasons[0] || '该干员可获得此装备' });
        }
      }
    }
  }
  return hits.sort((a, b) => a.slot - b.slot || a.equipment.localeCompare(b.equipment, 'zh-CN'));
}

/** Persistent watch list + prominent current-shop hit banner. The list lives only on this device. */
export function WsyxEquipmentTracker({ intel }: { intel: WsyxTacticsIntel }) {
  const [choosing, setChoosing] = useState(false);
  const [tierFilter, setTierFilter] = useState<number | null>(null);
  const [tracked, setTracked] = useState<string[]>(loadTracked);
  useEffect(() => {
    try { localStorage.setItem(TRACK_KEY, JSON.stringify(tracked)); } catch { /* 文件源或隐私模式忽略 */ }
  }, [tracked]);
  const hits = trackedHits(tracked, intel);
  const catalog = intel.equipmentCatalog?.length
    ? intel.equipmentCatalog
    : [...new Set((intel.equipmentSources || []).flatMap((x) => x.items))].map((name) => ({ name, tier: 0 }));
  const tiers = [...new Set(catalog.map((x) => x.tier))].sort((a, b) => a - b);
  const add = (name: string) => {
    if (!name) return;
    setTracked((old) => old.includes(name) ? old : [...old, name].slice(0, MAX_TRACKED));
  };
  const remove = (name: string) => setTracked((old) => old.filter((x) => x !== name));
  return (
    <>
      {hits.length > 0 && (
        <section class="wsyx-track-alert" data-wsyx-track-alert="1" role="status">
          <div class="wsyx-track-alert-head">
            <span class="wsyx-track-alert-icon">!</span>
            <strong>追踪装备命中</strong>
            <span class="wsyx-track-alert-count">{hits.length} 条</span>
          </div>
          {hits.map((hit) => (
            <div key={`${hit.slot}:${hit.via}:${hit.equipment}`} class="wsyx-track-hit">
              <span class="wsyx-track-slot mono">第{hit.slot}格</span>
              {hit.via === 'shelf' ? (
                <span class="wsyx-track-hit-main"><b>{hit.shopName}</b> 在售</span>
              ) : (
                <span class="wsyx-track-hit-main"><b>{hit.shopName}</b> → 可获得 <b>{hit.equipment}</b></span>
              )}
              <span class="wsyx-track-reason" title={hit.reason}>{hit.reason}</span>
            </div>
          ))}
        </section>
      )}
      <section class="wsyx-tracker">
        <div class="wsyx-tracker-head">
          <strong>装备追踪</strong>
          <span>{tracked.length ? `已追踪 ${tracked.length} 件 · 仅本机` : '未追踪 · 商店命中会提醒'}</span>
        </div>
        {tracked.length > 0 && (
          <div class="wsyx-tracker-list">
            {tracked.map((name) => (
              <span key={name} class="wsyx-track-chip">
                {name}
                <button
                  type="button"
                  data-direct-click="1"
                  aria-label={`取消追踪 ${name}`}
                  title={`取消追踪 ${name}`}
                  onClick={() => remove(name)}
                >×</button>
              </span>
            ))}
          </div>
        )}
        <button
          type="button"
          class="wsyx-tracker-select"
          data-direct-click="1"
          aria-expanded={choosing}
          onClick={() => setChoosing(value => !value)}
        >{choosing ? '收起装备选择' : '＋ 添加要追踪的装备…'}</button>
        {choosing && (
          <div class="wsyx-tracker-picker" data-interactive-surface="1">
            <div class="wsyx-tracker-tiers" role="group" aria-label="装备阶数">
              {[null, ...tiers].map(tier => (
                <button
                  key={tier ?? 'all'}
                  type="button"
                  data-direct-click="1"
                  aria-pressed={tierFilter === tier}
                  onClick={() => setTierFilter(tier)}
                >{tier == null ? '全部' : tier > 0 ? tier + '阶' : '其他'}</button>
              ))}
            </div>
            <div class="wsyx-tracker-options">
              {catalog.filter(x => tierFilter == null || x.tier === tierFilter).map(x => (
                <button
                  key={x.name}
                  type="button"
                  data-direct-click="1"
                  aria-pressed={tracked.includes(x.name)}
                  disabled={!tracked.includes(x.name) && tracked.length >= MAX_TRACKED}
                  onClick={() => tracked.includes(x.name) ? remove(x.name) : add(x.name)}
                >{tracked.includes(x.name) ? '✓ ' : '＋ '}{x.name}</button>
              ))}
              {!catalog.length && <span>装备目录尚未同步，等待本轮情报更新</span>}
            </div>
            <div class="wsyx-tracker-limit">点击装备切换追踪，最多 {MAX_TRACKED} 件 · 仅本机保存</div>
          </div>
        )}

      </section>
    </>
  );
}
