import { useState } from 'preact/hooks';
import type { ViewState, WsyxTacticsState } from '@shared/types';
import { WsyxTacticsDetail } from './WsyxTacticsWidget';

export type QuickModalTab = 'sim' | 'team' | 'attr';

interface Props {
  tab: QuickModalTab | null;
  state: ViewState;
  tactics: WsyxTacticsState | null;
  assetsBase: string;
  onSelectTab: (tab: QuickModalTab) => void;
  onClose: () => void;
  onRerunSim: (bonds?: string[]) => void;
}

function avatarUrl(assetsBase: string, av: string): string {
  return `${assetsBase}/operator-avatars/${encodeURIComponent(av)}.png`;
}

export function QuickModalLayer({ tab, state, tactics, assetsBase, onSelectTab, onClose, onRerunSim }: Props) {
  const [attrScope, setAttrScope] = useState<'total' | 'round'>('total');

  if (!tab) return null;

  return (
    <div class="ov-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div class="ov-modal-card ov-tactical" data-interactive-surface="1">
        <div class="ov-modal-head">
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              class={`ov-tab-btn ${tab === 'sim' ? 'on' : ''}`}
              onClick={() => onSelectTab('sim')}
            >
              战术 摆位
            </button>
            <button
              class={`ov-tab-btn ${tab === 'team' ? 'on' : ''}`}
              onClick={() => onSelectTab('team')}
            >
              4人队伍
            </button>
            <button
              class={`ov-tab-btn ${tab === 'attr' ? 'on' : ''}`}
              onClick={() => onSelectTab('attr')}
            >
              盟约归因
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {tab === 'sim' && (
              <button class="ov-btn" onClick={() => onRerunSim()}>
                ↻ 让 战术 重算
              </button>
            )}
            {tab === 'attr' && (
              <button
                class="ov-btn"
                onClick={() => setAttrScope((s) => (s === 'total' ? 'round' : 'total'))}
              >
                {attrScope === 'total' ? '全对局累计' : '本回合新增'}
              </button>
            )}
            <button class="ov-btn" onClick={onClose}>
              关闭 ×
            </button>
          </div>
        </div>

        <div class="ov-modal-body">
          {tab === 'sim' && <WsyxTacticsDetail state={state} tactics={tactics} assetsBase={assetsBase} onRerun={onRerunSim} />}
          {tab === 'team' && <TeamTab state={state} assetsBase={assetsBase} />}
          {tab === 'attr' && <AttrTab state={state} scope={attrScope} />}
        </div>
      </div>
    </div>
  );
}

function TeamTab({ state, assetsBase }: { state: ViewState; assetsBase: string }) {
  const players = state.players ?? [];
  if (!players.length) {
    return <div class="ov-muted" style={{ padding: '16px 4px', textAlign: 'center' }}>等待全队阵容同步…</div>;
  }

  return (
    <div class="ov-team-grid">
      {players.map((p) => {
        const isSelf = state.mySeat != null && p.seat === state.mySeat;
        const units = p.board.length ? p.board : p.lineup;
        const activeBonds = (p.covenants ?? []).filter((c) => c.active).slice(0, 4);
        const nick = p.profile?.nick || `${p.seat}P`;
        return (
          <div key={p.seat} class={`ov-team-card ${isSelf ? 'is-self' : ''}`}>
            <div class="ov-row" style={{ marginBottom: '5px' }}>
              <span style={{ fontWeight: 700, color: isSelf ? 'var(--ak-amber-soft)' : '#f8fafc' }}>
                {p.seat}P · {nick}{isSelf ? ' (我)' : ''}
              </span>
              <span class="mono" style={{ fontSize: '12px', color: '#cbd5e1' }}>
                HP {p.hp ?? '—'} · 终{p.term ?? '—'}
              </span>
            </div>

            {activeBonds.length > 0 && (
              <div class="ov-chip-wrap" style={{ marginBottom: '6px' }}>
                {activeBonds.map((b) => (
                  <span key={b.id} class="ov-pill-cyan mono" style={{ fontSize: '11px' }}>
                    {b.name}{b.stack && b.stackCount != null ? ` ${b.stackCount}` : ''}
                  </span>
                ))}
              </div>
            )}

            <div class="ov-avatar-grid">
              {units.slice(0, 10).map((u) => (
                <div key={u.id} class={`ov-avatar-cell ${u.star ? 'is-elite' : ''}`} title={`${u.n}${u.standInFor ? `（替补·${u.standInFor}）` : ''}${u.eq.length ? ' · ' + u.eq.join('/') : ''}`}>
                  {u.av ? (
                    <img
                      src={avatarUrl(assetsBase, u.av)}
                      alt={u.n}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : null}
                  <span class="ov-avatar-lbl">{u.n.slice(0, 3)}</span>
                </div>
              ))}
              {!units.length && <span class="ov-muted" style={{ fontSize: '11px' }}>暂无上阵快照</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function AttrTab({ state, scope }: { state: ViewState; scope: 'total' | 'round' }) {
  const summary = state.covenantAttribution;
  if (!summary || !summary.bonds.length) {
    return <div class="ov-muted" style={{ padding: '16px 4px', textAlign: 'center' }}>暂无盟约叠层归因记录</div>;
  }

  const bonds = summary.bonds.filter((b) => (scope === 'round' ? b.roundDelta > 0 : b.total > 0));
  if (!bonds.length) {
    return (
      <div class="ov-muted" style={{ padding: '16px 4px', textAlign: 'center' }}>
        {scope === 'round' ? '本回合暂无新增叠层' : '暂无叠层'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {bonds.map((b) => {
        const list = scope === 'round' ? b.roundSources : b.sources;
        const headVal = scope === 'round' ? `+${b.roundDelta}` : `${b.total}层`;
        const maxS = Math.max(1, ...list.map((s) => s.stacks));
        return (
          <div key={b.bondId} class="ov-attr-card">
            <div class="ov-row" style={{ marginBottom: '4px' }}>
              <span style={{ fontWeight: 700, color: 'var(--ak-amber-soft)' }}>{b.name}</span>
              <span class="mono" style={{ fontWeight: 700 }}>{headVal}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {list.slice(0, 6).map((s) => (
                <div key={s.key} class="ov-unit-row" style={{ fontSize: '12px' }}>
                  <span style={{ width: '116px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {s.name}
                  </span>
                  <div class="ov-progress-track" style={{ flex: 1 }}>
                    <div
                      style={{
                        width: `${Math.round((s.stacks / maxS) * 100)}%`,
                        background: s.kind === 'residual' ? '#64748b' : s.kind === 'boss' ? '#fb7185' : '#38bdf8',
                      }}
                    />
                  </div>
                  <span class="mono" style={{ width: '48px', textAlign: 'right' }}>+{s.stacks}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
