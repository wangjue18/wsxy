import { useState } from 'preact/hooks';
import type { ViewState } from '@shared/types';
import {
  matchesWsyxState,
  type WsyxTacticsPlan,
  type WsyxTacticsResult,
  type WsyxTacticsScore,
  type WsyxTacticsState,
  type WsyxTacticsUnit,
} from '@shared/wsyx-tactics';
import { WsyxWaveIntel } from './WsyxWaveIntel';
import { WsyxEquipmentTracker } from './WsyxEquipmentTracker';

interface WidgetProps {
  state: ViewState;
  tactics: WsyxTacticsState | null;
  assetsBase: string;
  onRerun: (bonds?: string[]) => void;
  onOpenDetail?: () => void;
}

const PROFILE_NAMES: Record<string, string> = { quick: '快速', normal: '标准', deep: '深入' };
const DIRECTION_NAMES = ['上', '右', '下', '左'];
const DIRECTION_ARROWS = ['↑', '→', '↓', '←'];
const DISPLAY_KEY = 'wsyx.overlay.tactics.unitDisplay';
const STAGE_LABELS: Record<string, string> = {
  battle: '战斗', prepEnd: '休整结束', battleEnd: '战斗结束', roundStart: '回合开始',
  nextPrep: '进入休整', other: '其他',
};
const STAGE_ORDER = ['battle', 'prepEnd', 'battleEnd', 'roundStart', 'nextPrep', 'other'];

function fmtNum(n: number): string {
  const v = Math.round(n * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function fmtPct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function viewingTeammateSeat(state: ViewState): number | null {
  return state.viewingSeat != null && state.viewingSeat !== state.mySeat ? state.viewingSeat : null;
}

function usableResult(state: ViewState, tactics: WsyxTacticsState | null): tactics is WsyxTacticsState & { result: WsyxTacticsResult } {
  return Boolean(tactics && tactics.status === 'ready' && tactics.result && matchesWsyxState(tactics, state));
}

interface WaitingInfo {
  busy: boolean;
  text: string;
  progress?: { done: number; limit: number; seeds: number };
}

function waitingInfo(state: ViewState, tactics: WsyxTacticsState | null): WaitingInfo {
  const text = (s: string): WaitingInfo => ({ busy: false, text: s });
  if (!tactics) return text('等待连接 · 在 WSYX「战术推演」开启实时跟随');
  if (tactics.status === 'inactive' || !tactics.follow) {
    return text(tactics.message || '在 WYX 「战术推演」开启实时跟随，即可在这里看到摆位建议');
  }
  if (state.mySeat == null) return text('等待本局座位同步…');
  const identified = Number.isInteger(tactics.round) && typeof tactics.boardSignature === 'string';
  if (identified && !matchesWsyxState(tactics, state)) {
    const mate = viewingTeammateSeat(state);
    return text(mate != null ? `WSYX 正在同步队友 ${mate}P 的摆位与漏怪预测…` : 'WSYX 正在同步当前摆位…');
  }
  if (tactics.status === 'error') return text(tactics.message || 'WSYX 推演失败');
  if (tactics.status === 'stopped') return text(tactics.message || 'WSYX 推演已取消，可重新推演');
  if (tactics.status === 'running') {
    const p = tactics.progress;
    return {
      busy: true,
      text: p ? `WSYX 正在比较摆位　${p.done} / ${p.limit} 套 · 每套 ${p.seeds} 次` : 'WSYX 正在比较摆位…',
      progress: p,
    };
  }
  return { busy: true, text: tactics.message || 'WSYX 正在准备当前局面…', progress: tactics.progress };
}

function StatusBody({ info }: { info: WaitingInfo }) {
  return (
    <div class="wsyx-status-body">
      <div class={`wsyx-status-text ${info.busy ? 'is-busy' : ''}`}>{info.text}</div>
      {info.progress && (
        <div class="ov-progress-track wsyx-progress">
          <div style={{ width: `${Math.round((info.progress.done / Math.max(1, info.progress.limit)) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

function changesFor(plan: WsyxTacticsPlan, original: WsyxTacticsScore): string[] {
  const before = new Map<number, WsyxTacticsUnit>(original.board.map((u) => [u.uid, u]));
  const swaps: string[] = [], out: string[] = [];
  for (const [i, u] of plan.board.entries()) {
    if (u.fromSlot != null) {
      const replaced = original.board[i];
      swaps.push(`备战${u.fromSlot + 1}格 ${u.name} #${u.uid} 换下 ${replaced.name} #${replaced.uid} → (${u.x},${u.y}) 朝${DIRECTION_NAMES[u.dir] || '?'}`);
      continue;
    }
    const old = before.get(u.uid);
    if (!old) continue;
    const moved = u.x !== old.x || u.y !== old.y;
    const turned = u.dir !== old.dir;
    if (!moved && !turned) continue;
    const name = u.name || old.name || `#${u.uid}`;
    if (moved && turned) out.push(`${name} (${old.x},${old.y})→(${u.x},${u.y}) 朝${DIRECTION_NAMES[u.dir] || '?'}`);
    else if (moved) out.push(`${name} (${old.x},${old.y})→(${u.x},${u.y})`);
    else out.push(`${name} (${u.x},${u.y}) 朝${DIRECTION_NAMES[old.dir] || '?'}→${DIRECTION_NAMES[u.dir] || '?'}`);
  }
  return [...swaps, ...out];
}

type UnitDisplay = 'avatar' | 'name';

function useUnitDisplay(): [UnitDisplay, (mode: UnitDisplay) => void] {
  const [display, setDisplay] = useState<UnitDisplay>(() => {
    try { return localStorage.getItem(DISPLAY_KEY) === 'name' ? 'name' : 'avatar'; } catch { return 'avatar'; }
  });
  const change = (mode: UnitDisplay) => {
    setDisplay(mode);
    try { localStorage.setItem(DISPLAY_KEY, mode); } catch { /* 文件源或隐私模式忽略 */ }
  };
  return [display, change];
}

function BoardPreview({ result, plan, assetsBase, display }: {
  result: WsyxTacticsResult;
  plan: WsyxTacticsPlan;
  assetsBase: string;
  display: UnitDisplay;
}) {
  const land = new Map((result.tiles || []).map((t) => [`${t.x},${t.y}`, t.type]));
  const units = new Map(plan.board.map((u) => [`${u.x},${u.y}`, u]));
  const old = new Map(result.original.board.map((u) => [u.uid, u]));
  const summons = new Set((result.summons || []).map((s) => `${s.x},${s.y}`));
  const cells: Array<{ x: number; y: number }> = [];
  for (let x = 5; x >= 2; x--) for (let y = 2; y <= 10; y++) cells.push({ x, y });
  return (
    <div
      class={`wsyx-board ${plan.key === 'stack' || plan.key === 'alternative' ? 'is-stack' : 'is-guard'}`}
      role="img"
      aria-label="WSYX 推荐摆位棋盘预览：上方 x=5、左侧 y=2，箭头表示朝向"
    >
      {cells.map(({ x, y }) => {
        const key = `${x},${y}`;
        const unit = units.get(key);
        const before = unit ? old.get(unit.uid) : null;
        const changed = Boolean(unit && (!before || unit.x !== before.x || unit.y !== before.y || unit.dir !== before.dir));
        const type = land.get(key) || 'void';
        const title = unit
          ? `(${key}) ${unit.name} #${unit.uid} 朝${DIRECTION_NAMES[unit.dir] || '?'}${changed ? ' · 已调整' : ''}`
          : `(${key})${type === 'void' ? ' 空地' : type === 'ranged' ? ' 高台' : ' 地面'}${summons.has(key) ? ' · 召唤物' : ''}`;
        const canAvatar = display === 'avatar' && Boolean(unit?.charId);
        return (
          <div
            key={key}
            class={`wsyx-tile ${type} ${unit ? 'occupied' : ''} ${changed ? 'changed' : ''}`}
            title={title}
          >
            {unit && (
              <>
                <span class="wsyx-tile-arrow">{DIRECTION_ARROWS[unit.dir] || '?'}</span>
                {canAvatar ? (
                  <span class="wsyx-tile-face">
                    <img
                      src={`${assetsBase}/operator-avatars/${encodeURIComponent(unit.charId || '')}.png`}
                      alt={unit.name}
                      draggable={false}
                      onError={(ev) => { (ev.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                    <em>{unit.name}</em>
                  </span>
                ) : <span class="wsyx-tile-name">{unit.name}</span>}
              </>
            )}
            {!unit && summons.has(key) && <span class="wsyx-tile-summon">召</span>}
          </div>
        );
      })}
    </div>
  );
}

function PlanView({
  result,
  round,
  profile,
  assetsBase,
  viewingMateSeat = null,
  detailed = false,
  onRerun,
}: {
  result: WsyxTacticsResult;
  round: number | undefined;
  profile: string | undefined;
  assetsBase: string;
  viewingMateSeat?: number | null;
  detailed?: boolean;
  onRerun?: (bonds?: string[]) => void;
}) {
  const [picked, setPicked] = useState('stack');
  const [unitDisplay, setUnitDisplay] = useUnitDisplay();
  const chosen = result.plans.find((p) => p.key === picked)
    ?? result.plans.find((p) => p.key === 'stack')
    ?? result.plans[0];
  if (!chosen) return <div class="wsyx-status-body"><div class="wsyx-status-text">WSYX 没有返回可用摆位。</div></div>;
  const changes = changesFor(chosen, result.original);
  const bonds = Object.entries(chosen.byBond).sort((a, b) => b[1] - a[1]);
  const targets = result.targetBonds || [];
  const targeting = targets.length > 0;
  const gainOf = (row?: Record<string, number>) => targeting
    ? Object.entries(row || {}).reduce((sum, [id, n]) => sum + (targets.includes(id) ? n : 0), 0)
    : undefined;
  const chosenGain = targeting ? gainOf(chosen.byBond) ?? 0 : chosen.effectiveLayers ?? chosen.layers;
  const originalGain = targeting ? gainOf(result.original.byBond) ?? 0 : result.original.effectiveLayers ?? result.original.layers;
  const choices = result.bondChoices?.length ? result.bondChoices
    : (result.targetBonds || []).filter(id => Boolean(result.bondNames[id]));
  const toggleTarget = (id: string) => onRerun?.(
    targets.includes(id) ? targets.filter(x => x !== id) : [...targets, id],
  );
  const more = detailed ? changes : changes.slice(0, 3);
  const profileName = PROFILE_NAMES[profile || ''] || profile || '标准';
  const target = result.targetRound && round && result.targetRound !== round ? ` · 预演 R${result.targetRound}` : '';
  const leakTone = (chosen.leaks > 0 || chosen.worst > 0) ? 'is-leak' : 'is-safe';
  const unitRows = Object.entries(chosen.byUnit || {}).map(([uid, byBond]) => ({
    uid: Number(uid),
    name: result.unitMeta?.[uid]?.name || chosen.board.find((u) => String(u.uid) === uid)?.name || `#${uid}`,
    total: gainOf(byBond) ?? Object.values(byBond).reduce((sum, n) => sum + n, 0),
    bonds: Object.entries(byBond).filter(([id, n]) => n > 0 && (!targeting || targets.includes(id))).sort((a, b) => b[1] - a[1]),
  })).filter((u) => u.total > 0.01).sort((a, b) => b.total - a.total || a.uid - b.uid);
  const nameCounts = new Map<string, number>();
  for (const u of unitRows) nameCounts.set(u.name, (nameCounts.get(u.name) || 0) + 1);
  const attributed = unitRows.reduce((sum, u) => sum + u.total, 0);
  const unattributed = chosenGain - attributed;
  const stageRows = Object.entries(chosen.byStage || {}).map(([id, row]) => ({
    id, total: gainOf(row) ?? Object.values(row).reduce((sum, n) => sum + n, 0),
  })).filter((s) => s.total > 0.01).sort((a, b) => STAGE_ORDER.indexOf(a.id) - STAGE_ORDER.indexOf(b.id));

  return (
    <>
      <div class="wsyx-tabs" role="tablist" aria-label="WSYX 推荐方案">
        {result.plans.map((plan) => (
          <button
            key={plan.key}
            type="button"
            role="tab"
            aria-selected={chosen.key === plan.key}
            class={`wsyx-tab ${chosen.key === plan.key ? 'on' : ''}`}
            data-direct-click="1"
            onClick={() => setPicked(plan.key)}
          >
            {plan.label}
          </button>
        ))}
      </div>

      {detailed && (
        <div class="wsyx-detail-sub">
          {result.mapName || '当前地图'} · 第 {round ?? '—'} 回合{viewingMateSeat != null ? ` · 观战 ${viewingMateSeat}P` : ''}
          {' '}· {result.count} 名预计敌人 · {profileName}{target}
        </div>
      )}

      <div class="wsyx-mainline">
        <div class="wsyx-layers">
          <strong class="mono">+{fmtNum(chosenGain)}</strong>
          <small>{targeting ? '有效词条叠层' : '平均新增层'}</small>
        </div>
        <div class="wsyx-leak-stats">
          <span class={`wsyx-leak ${leakTone}`}>均漏 <b class="mono">{fmtNum(chosen.leaks)}</b></span>
          <span class={`wsyx-leak ${leakTone}`}>最多 <b class="mono">{chosen.worst}</b></span>
          <span class={`wsyx-leak ${chosen.clear >= 1 ? 'is-safe' : ''}`}>零漏 <b class="mono">{fmtPct(chosen.clear)}</b></span>
        </div>
      </div>

      {chosen.diagnosis && (
        <div class={`wsyx-leak-why is-${chosen.diagnosis.kind}`}>
          <div class="wsyx-leak-why-head"><span>漏怪原因</span><strong>{chosen.diagnosis.summary}</strong></div>
          {chosen.diagnosis.details.map((line) => <div key={line} class="wsyx-leak-why-line">{line}</div>)}
        </div>
      )}

      {choices.length > 0 && (
        <div class="wsyx-effective" role="group" aria-label="叠层有效词条">
          <span class="wsyx-effective-label">有效词条</span>
          <button
            type="button" data-direct-click="1" aria-pressed={!targeting}
            class={`wsyx-effective-chip ${targeting ? '' : 'on'}`}
            onClick={() => onRerun?.([])} title="所有盟约层都计入叠层目标"
          >全部</button>
          {choices.map((id) => (
            <button
              key={id} type="button" data-direct-click="1" aria-pressed={targets.includes(id)}
              class={`wsyx-effective-chip ${targets.includes(id) ? 'on' : ''}`}
              onClick={() => toggleTarget(id)}
              title={`只把「${result.bondNames[id] || id}」的预计新增层计入叠层目标，可多选`}
            >{result.bondNames[id] || id}</button>
          ))}
        </div>
      )}

      <div class={`wsyx-bonds ${targeting ? 'is-targeted' : ''}`}>
        {bonds.length
          ? bonds.map(([id, value]) => (
            <span key={id} class={`wsyx-bond ${targets.includes(id) ? 'is-target' : ''}`}>
              {result.bondNames[id] || id}<b class="mono">+{fmtNum(value)}</b>
            </span>
          ))
          : <span class="wsyx-none">没有新增盟约层</span>}
      </div>

      {chosen.bondChanges?.length ? (
        <div class="wsyx-bonds">
          换人后盟约档位
          {chosen.bondChanges.map(({ id, from, to }) => (
            <span key={id} class="wsyx-bond">{result.bondNames[id] || id} {from} → {to}</span>
          ))}
        </div>
      ) : null}

      <div class="wsyx-board-head">
        <span>摆位预览 <small>上 x=5 · 左 y=2</small></span>
        <div class="wsyx-view-toggle" role="group" aria-label="干员名称显示方式">
          <button
            type="button"
            class={unitDisplay === 'avatar' ? 'on' : ''}
            data-direct-click="1"
            aria-pressed={unitDisplay === 'avatar'}
            onClick={() => setUnitDisplay('avatar')}
            title="棋盘上的干员显示为头像"
          >头像</button>
          <button
            type="button"
            class={unitDisplay === 'name' ? 'on' : ''}
            data-direct-click="1"
            aria-pressed={unitDisplay === 'name'}
            onClick={() => setUnitDisplay('name')}
            title="棋盘上的干员显示为名称"
          >名称</button>
        </div>
      </div>
      <BoardPreview result={result} plan={chosen} assetsBase={assetsBase} display={unitDisplay} />

      {(unitRows.length > 0 || stageRows.length > 0 || unattributed > 0.05) && (
        <div class="wsyx-breakdown">
          <div class="wsyx-breakdown-head">逐干员叠层 <small>预计均值</small></div>
          {unitRows.length > 0 && (
            <div class="wsyx-units">
              {unitRows.map((u) => (
                <span
                  key={u.uid}
                  class="wsyx-unit-chip"
                  title={`${u.name} #${u.uid} · 预计 +${fmtNum(u.total)} 层\n${u.bonds.map(([id, n]) => `${result.bondNames[id] || id} +${fmtNum(n)}`).join(' · ')}`}
                >
                  <span>{u.name}{(nameCounts.get(u.name) || 0) > 1 ? ` #${u.uid}` : ''}</span>
                  <b class="mono">+{fmtNum(u.total)}</b>
                  {detailed && <em>{u.bonds.map(([id, n]) => `${result.bondNames[id] || id}+${fmtNum(n)}`).join(' / ')}</em>}
                </span>
              ))}
              {unattributed > 0.05 && <span class="wsyx-unit-chip is-other"><span>未归因</span><b class="mono">+{fmtNum(unattributed)}</b></span>}
            </div>
          )}
          {stageRows.length > 0 && (
            <div class="wsyx-stages">
              <span class="wsyx-stages-label">来源</span>
              {stageRows.map((s) => (
                <span key={s.id} class="wsyx-stage">{STAGE_LABELS[s.id] || s.id}<b class="mono">+{fmtNum(s.total)}</b></span>
              ))}
            </div>
          )}
        </div>
      )}

      <div class="wsyx-changes">
        <div class="wsyx-changes-head">
          摆位调整{changes.length ? ` · ${changes.length} 处` : ''}
        </div>
        {changes.length ? (
          <div class="wsyx-change-list">
            {more.map((line, index) => <div key={index} class="wsyx-change" title={line}>{line}</div>)}
            {!detailed && changes.length > more.length && (
              <div class="wsyx-more-changes">还有 {changes.length - more.length} 处，点「详情」查看全部</div>
            )}
          </div>
        ) : <div class="wsyx-same">与当前摆位相同，无需调整</div>}
      </div>

      {detailed && (
        <div class="wsyx-detail-original">
          <span>原摆位</span>
          <span class="mono">平均漏怪 {fmtNum(result.original.leaks)} · {targeting ? '有效词条' : '平均新增'} {fmtNum(originalGain)} 层</span>
          <span class="mono">单次最多漏 {result.original.worst}</span>
        </div>
      )}

      <div class="wsyx-foot">
        <span>{viewingMateSeat != null ? `观战 ${viewingMateSeat}P · ` : ''}{profileName} · Live 推演 {result.evaluated} 套 × {result.seeds} 次{target}</span>
        {Boolean(result.benchEvaluated) && <span>其中 {result.benchEvaluated} 套含备战区换人</span>}
        {detailed && result.search && (
          <span>退火初筛 {result.search.scored} 套 · 其中 {result.search.submitted} 套进入推演</span>
        )}
        {detailed && result.assumptions.length > 0 && (
          <span class="wsyx-assumption">{result.assumptions.join(' · ')}</span>
        )}
      </div>
    </>
  );
}

function HeaderControls({ onRerun, onOpenDetail }: { onRerun: () => void; onOpenDetail?: () => void }) {
  return (
    <div class="wsyx-controls">
      <button
        type="button"
        class="ov-btn ov-btn-direct wsyx-icon-btn"
        data-direct-click="1"
        onClick={() => onRerun()}
        title="让 WSYX 重新推演当前局面（沿用工作台的档位与锁定）"
      >↻</button>
      {onOpenDetail && (
        <button
          type="button"
          class="ov-btn ov-btn-direct wsyx-detail-btn"
          data-direct-click="1"
          onClick={onOpenDetail}
          title="查看全部推荐与摆位调整"
        >详情</button>
      )}
    </div>
  );
}

export function WsyxTacticsWidget({ state, tactics, assetsBase, onRerun, onOpenDetail }: WidgetProps) {
  const ready = usableResult(state, tactics);
  const info = ready ? null : waitingInfo(state, tactics);
  const accent = !ready && (tactics?.status === 'error') ? 'accent-rose' : 'accent-cyan';
  const round = ready ? tactics.round : tactics?.round;
  const profile = ready ? tactics.profile : tactics?.profile;
  const mateSeat = viewingTeammateSeat(state);
  return (
    <div class={`ov-card ov-card-pad ov-pred-card wsyx-card ${accent}`}>
      <div class="ov-row wsyx-head">
        <div class="wsyx-title-group">
          <span class="ov-title">WSYX 摆位</span>
          {round != null && <span class="ov-muted wsyx-round">R{round}{mateSeat != null ? ` · 队友 ${mateSeat}P` : ''}</span>}
        </div>
        <HeaderControls onRerun={onRerun} onOpenDetail={onOpenDetail} />
      </div>
      {tactics?.intel && tactics.round === state.round && state.phase === 'prep'
        && <WsyxEquipmentTracker intel={tactics.intel} />}
      {ready
        ? <>
          <PlanView result={tactics.result} round={round} profile={profile} assetsBase={assetsBase} viewingMateSeat={mateSeat} onRerun={onRerun} />
          <WsyxWaveIntel state={state} tactics={tactics} />
        </>
        : <StatusBody info={info!} />}
    </div>
  );
}

export function WsyxTacticsDetail({ state, tactics, assetsBase, onRerun }: {
  state: ViewState;
  tactics: WsyxTacticsState | null;
  assetsBase: string;
  onRerun: (bonds?: string[]) => void;
}) {
  const ready = usableResult(state, tactics);
  const mateSeat = viewingTeammateSeat(state);
  if (!ready) {
    const info = waitingInfo(state, tactics);
    return (
      <div class="wsyx-detail-empty">
        <div class="wsyx-status-text">{info.text}</div>
        <div class="wsyx-detail-hint">WSYX 的摆位搜索在 WSYX 作战工作台中运行；保持「跟随实时局面」开启即可自动刷新。观战队友时，WSYX 会自动接收该队友的当前阵容并给出漏怪预测。</div>
        <HeaderControls onRerun={onRerun} />
      </div>
    );
  }
  return (
    <div class="wsyx-detail">
      <div class="wsyx-detail-head">
        <strong>WSYX 摆位推演</strong>
        <HeaderControls onRerun={onRerun} />
      </div>
      <PlanView result={tactics.result} round={tactics.round} profile={tactics.profile} assetsBase={assetsBase} viewingMateSeat={mateSeat} detailed onRerun={onRerun} />
      {tactics.intel && tactics.round === state.round && state.phase === 'prep'
        && <WsyxEquipmentTracker intel={tactics.intel} />}
      <WsyxWaveIntel state={state} tactics={tactics} />
    </div>
  );
}
