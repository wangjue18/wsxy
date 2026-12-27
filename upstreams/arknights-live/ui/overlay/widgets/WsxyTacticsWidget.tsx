import { useEffect, useRef, useState } from 'preact/hooks';
import type { ViewState } from '@shared/types';
import {
  matchesWsxyState, overlayBoardSignature,
  type WsxyTacticsPlan,
  type WsxyTacticsResult,
  type WsxyTacticsScore,
  type WsxyTacticsState,
  type WsxyTacticsUnit,
} from '@shared/wsxy-tactics';
import { WsxyWaveIntel } from './WsxyWaveIntel';
import { WsxyEquipmentTracker } from './WsxyEquipmentTracker';

interface WidgetProps {
  showTactics?:boolean;
  showEquipment?:boolean;
  showShop?:boolean;
  state: ViewState;
  tactics: WsxyTacticsState | null;
  assetsBase: string;
  onRerun: (bonds?: string[]) => void;
  onOpenDetail?: () => void;
}

const PROFILE_NAMES: Record<string, string> = { quick: '快速', normal: '标准', deep: '深入' };
const DIRECTION_NAMES = ['上', '右', '下', '左'];
const DIRECTION_ARROWS = ['↑', '→', '↓', '←'];
const DISPLAY_KEY = 'wsxy.overlay.tactics.unitDisplay';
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

function usableResult(state: ViewState, tactics: WsxyTacticsState | null): tactics is WsxyTacticsState & { result: WsxyTacticsResult } {
  return Boolean(tactics && (tactics.status === 'ready' || tactics.status === 'running') && tactics.result && matchesWsxyState(tactics, state));
}

interface WaitingInfo {
  busy: boolean;
  text: string;
  progress?: { done: number; limit: number; seeds: number; stage?: string };
}

function waitingInfo(state: ViewState, tactics: WsxyTacticsState | null): WaitingInfo {
  const text = (s: string): WaitingInfo => ({ busy: false, text: s });
  if (!tactics) return text('等待内置战术服务同步局面');
  if (tactics.status === 'inactive' || !tactics.follow) {
    return text(tactics.message || '在 Live 开启监听后，将自动显示摆位建议');
  }
  if (state.mySeat == null) return text('等待本局座位同步…');
  const identified = Number.isInteger(tactics.round) && typeof tactics.boardSignature === 'string';
  if (identified && !matchesWsxyState(tactics, state)) {
    const mate = viewingTeammateSeat(state);
    return text(mate != null ? `战术服务正在同步队友 ${mate}P 的摆位与漏怪预测…` : '战术服务正在同步当前摆位…');
  }
  if (tactics.status === 'error') return text(tactics.message || '战术推演失败');
  if (tactics.status === 'stopped') return text(tactics.message || '战术推演已取消，可重新推演');
  if (tactics.status === 'running') {
    const p = tactics.progress;
    return {
      busy: true,
      text: p ? `${p.stage === 'finalize' ? '正在精评' : p.stage === 'screen' ? '正在初筛' : '正在推演'}　${p.done} / ${p.limit} 套 · 每套 ${p.seeds} 次` : '战术服务正在比较摆位…',
      progress: p,
    };
  }
  return { busy: true, text: tactics.message || '战术服务正在准备当前局面…', progress: tactics.progress };
}

function StatusBody({ info }: { info: WaitingInfo }) {
  return (
    <div class="wsxy-status-body">
      <div class={`wsxy-status-text ${info.busy ? 'is-busy' : ''}`}>{info.text}</div>
      {info.progress && (
        <div class="ov-progress-track wsxy-progress">
          <div style={{ width: `${Math.round((info.progress.done / Math.max(1, info.progress.limit)) * 100)}%` }} />
        </div>
      )}
    </div>
  );
}

function changesFor(plan: WsxyTacticsPlan, original: WsxyTacticsScore): string[] {
  const before = new Map<number, WsxyTacticsUnit>(original.board.map((u) => [u.uid, u]));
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
  result: WsxyTacticsResult;
  plan: WsxyTacticsPlan;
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
      class={`wsxy-board ${plan.key === 'stack' || plan.key === 'alternative' ? 'is-stack' : 'is-guard'}`}
      role="img"
      aria-label="战术 推荐摆位棋盘预览：上方 x=5、左侧 y=2，箭头表示朝向"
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
            class={`wsxy-tile ${type} ${unit ? 'occupied' : ''} ${changed ? 'changed' : ''}`}
            title={title}
          >
            {unit && (
              <>
                <span class="wsxy-tile-arrow">{DIRECTION_ARROWS[unit.dir] || '?'}</span>
                {canAvatar ? (
                  <span class="wsxy-tile-face">
                    <img
                      src={`${assetsBase}/operator-avatars/${encodeURIComponent(unit.charId || '')}.png`}
                      alt={unit.name}
                      draggable={false}
                      onError={(ev) => { (ev.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                    <em>{unit.name}</em>
                  </span>
                ) : <span class="wsxy-tile-name">{unit.name}</span>}
              </>
            )}
            {!unit && summons.has(key) && <span class="wsxy-tile-summon">召</span>}
          </div>
        );
      })}
    </div>
  );
}

function EffectiveBonds({ tactics, onRerun }: {
  tactics: WsxyTacticsState;
  onRerun: (bonds?: string[]) => void;
}) {
  const committed = tactics.targetBonds ?? tactics.result?.targetBonds ?? [];
  const selectionKey = (ids: string[]) => JSON.stringify([...ids].sort());
  const committedKey = selectionKey(committed);
  const [edit, setEdit] = useState<{ base: string; targets: string[]; submitted?: string } | null>(null);
  // Acknowledging one submission must not discard edits made while it was in flight.
  const activeEdit = edit?.base === committedKey || edit?.submitted === committedKey ? edit : null;
  const targets = activeEdit ? activeEdit.targets : committed;
  const dirty = selectionKey(targets) !== committedKey;
  const names = tactics.bondNames ?? tactics.result?.bondNames ?? {};
  const stableChoices = useRef<string[]>([]);
  for (const id of [...(tactics.bondChoices ?? tactics.result?.bondChoices ?? []), ...committed, ...targets]) {
    if (!stableChoices.current.includes(id)) stableChoices.current.push(id);
  }
  const choices = stableChoices.current;
  const change = (next: string[]) => setEdit({ base: committedKey, targets: next,
    submitted: activeEdit?.base === committedKey ? activeEdit.submitted : undefined });
  if (!choices.length) return null;
  return (
    <div class="wsxy-effective" role="group" aria-label="叠层有效词条" data-interactive-surface="1">
      <span class="wsxy-effective-label">有效词条</span>
      <div class="wsxy-effective-options">
      <button type="button" data-direct-click="1" aria-pressed={!targets.length}
        class={`wsxy-effective-chip ${targets.length ? '' : 'on'}`}
        onClick={() => change([])} title="所有盟约层都计入叠层目标">全部</button>
      {choices.map(id => (
        <button key={id} type="button" data-direct-click="1" aria-pressed={targets.includes(id)}
          class={`wsxy-effective-chip ${targets.includes(id) ? 'on' : ''}`}
          onClick={() => change(targets.includes(id) ? targets.filter(x => x !== id) : [...targets, id])}
          title={`把「${names[id] || id}」的预计新增层计入叠层目标，可多选`}
        >{names[id] || id}</button>
      ))}
      </div>
      <div class="wsxy-effective-actions">
      <button type="button" class="ov-btn ov-btn-direct" data-direct-click="1"
        disabled={!dirty} onClick={() => {
          setEdit({ base: committedKey, targets: [...targets], submitted: selectionKey(targets) });
          onRerun([...targets]);
        }}>按所选重算</button>
      <small class="wsxy-effective-hint">{dirty ? '未提交 · 可继续多选' : '修改后统一重算'}</small>
      </div>
    </div>
  );
}

function BondControls({ state, tactics, onRerun }: {
  state: ViewState;
  tactics: WsxyTacticsState | null;
  onRerun: (bonds?: string[]) => void;
}) {
  if (!tactics || state.phase !== 'prep' || viewingTeammateSeat(state) != null ||
      !matchesWsxyState(tactics, state) || tactics.result?.simulationOnly) return null;
  return <EffectiveBonds key={`${tactics.round}:${tactics.seat}:${tactics.revision}`} tactics={tactics} onRerun={onRerun} />;
}

function PlanView({
  result,
  round,
  profile,
  assetsBase,
  viewingMateSeat = null,
  detailed = false,
  appliedPlan, onApply,
}: {
  result: WsxyTacticsResult;
  round: number | undefined;
  profile: string | undefined;
  assetsBase: string;
  viewingMateSeat?: number | null;
  detailed?: boolean;
  appliedPlan?: string;
  onApply?: (plan: string | null) => void | Promise<boolean>;
}) {
  // Survival is the primary recommendation. Stacking and balance remain one click away.
  const [picked, setPicked] = useState('guard');
  const [applying,setApplying]=useState(false);
  const [applyError,setApplyError]=useState('');
  const [unitDisplay, setUnitDisplay] = useUnitDisplay();
  const chosen = result.plans.find((p) => p.key === picked)
    ?? result.plans.find((p) => p.key === 'guard')
    ?? result.plans[0];
  if(result.simulationOnly || viewingMateSeat != null) return (
    <div class="wsxy-status-body">
      <strong>队友当前阵容模拟</strong>
      <div>均漏 {fmtNum(result.original.leaks)} · 最多 {result.original.worst} · 零漏 {fmtPct(result.original.clear)}</div>
      <div>预计新增 {fmtNum(result.original.layers)} 层 · {result.seeds} 次样本</div>
      <small>观战时仅模拟当前阵容，不搜索或展示摆位方案。</small>
    </div>
  );
  if (!chosen) return <div class="wsxy-status-body"><div class="wsxy-status-text">战术服务没有返回可用摆位。</div></div>;
  const changes = changesFor(chosen, result.original);
  const bonds = Object.entries(chosen.byBond).sort((a, b) => b[1] - a[1]);
  const targets = result.targetBonds || [];
  const targeting = targets.length > 0;
  const gainOf = (row?: Record<string, number>) => targeting
    ? Object.entries(row || {}).reduce((sum, [id, n]) => sum + (targets.includes(id) ? n : 0), 0)
    : undefined;
  const chosenGain = targeting ? gainOf(chosen.byBond) ?? 0 : chosen.effectiveLayers ?? chosen.layers;
  const originalGain = targeting ? gainOf(result.original.byBond) ?? 0 : result.original.effectiveLayers ?? result.original.layers;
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
      {result.provisional && <div class="wsxy-application-note">{appliedPlan ? '已固定暂定方案' : '推演中 · 暂定推荐'} · 每套 {result.seeds} 次，尚未精评</div>}
      {onApply && <div class="wsxy-application-note" data-interactive-surface="1">
        <button type="button" class="ov-btn ov-btn-direct" data-direct-click="1"
          disabled={applying}
          onClick={async () => {
            setApplying(true);setApplyError('');
            try { if(await onApply(appliedPlan ? null : chosen.key)===false)setApplyError('方案已更新或服务未就绪，请等待后重试。'); }
            finally { setApplying(false); }
          }}
        >{applying ? '正在固定…' : appliedPlan ? '取消应用并重算' : '应用'}</button>
        <span>{applying ? '正在确认应用，请确认后再手动调整。' : appliedPlan ? '参考方案已固定，请手动照图调整；当前回合暂停自动重算。' : '应用后固定参考图，方便手动调整。'}</span>
      </div>}
      {applyError && <div class="wsxy-application-note">{applyError}</div>}
      <div class="wsxy-tabs" role="tablist" aria-label="战术 推荐方案">
        {result.plans.map((plan) => (
          <button
            key={plan.key}
            type="button"
            role="tab"
            aria-selected={chosen.key === plan.key}
            class={`wsxy-tab ${chosen.key === plan.key ? 'on' : ''}`}
            data-direct-click="1"
            onClick={() => setPicked(plan.key)}
          >
            {plan.label}
          </button>
        ))}
      </div>
      {chosen.sameAs && <div class="wsxy-application-note">
        与{result.plans.find(plan => plan.key === chosen.sameAs)?.label || chosen.sameAs}推荐摆位相同
      </div>}

      {detailed && (
        <div class="wsxy-detail-sub">
          {result.mapName || '当前地图'} · 第 {round ?? '—'} 回合{viewingMateSeat != null ? ` · 观战 ${viewingMateSeat}P` : ''}
          {' '}· {result.count} 名预计敌人 · {profileName}{target}
        </div>
      )}

      <div class="wsxy-mainline">
        <div class="wsxy-layers">
          <strong class="mono">+{fmtNum(chosenGain)}</strong>
          <small>{targeting ? '有效词条叠层' : '平均新增层'}</small>
        </div>
        <div class="wsxy-leak-stats">
          <span class={`wsxy-leak ${leakTone}`}>均漏 <b class="mono">{fmtNum(chosen.leaks)}</b></span>
          <span class={`wsxy-leak ${leakTone}`}>最多 <b class="mono">{chosen.worst}</b></span>
          <span class={`wsxy-leak ${chosen.clear >= 1 ? 'is-safe' : ''}`}>零漏 <b class="mono">{fmtPct(chosen.clear)}</b></span>
        </div>
      </div>

      {chosen.diagnosis && (
        <div class={`wsxy-leak-why is-${chosen.diagnosis.kind}`}>
          <div class="wsxy-leak-why-head"><span>漏怪原因</span><strong>{chosen.diagnosis.summary}</strong></div>
          {chosen.diagnosis.details.map((line) => <div key={line} class="wsxy-leak-why-line">{line}</div>)}
        </div>
      )}

      <div class={`wsxy-bonds ${targeting ? 'is-targeted' : ''}`}>
        {bonds.length
          ? bonds.map(([id, value]) => (
            <span key={id} class={`wsxy-bond ${targets.includes(id) ? 'is-target' : ''}`}>
              {result.bondNames[id] || id}<b class="mono">+{fmtNum(value)}</b>
            </span>
          ))
          : <span class="wsxy-none">没有新增盟约层</span>}
      </div>

      {chosen.bondChanges?.length ? (
        <div class="wsxy-bonds">
          换人后盟约档位
          {chosen.bondChanges.map(({ id, from, to }) => (
            <span key={id} class="wsxy-bond">{result.bondNames[id] || id} {from} → {to}</span>
          ))}
        </div>
      ) : null}

      <div class="wsxy-board-head">
        <span>摆位预览 <small>上 x=5 · 左 y=2</small></span>
        <div class="wsxy-view-toggle" role="group" aria-label="干员名称显示方式">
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
        <div class="wsxy-breakdown">
          <div class="wsxy-breakdown-head">逐干员叠层 <small>预计均值</small></div>
          {unitRows.length > 0 && (
            <div class="wsxy-units">
              {unitRows.map((u) => (
                <span
                  key={u.uid}
                  class="wsxy-unit-chip"
                  title={`${u.name} #${u.uid} · 预计 +${fmtNum(u.total)} 层\n${u.bonds.map(([id, n]) => `${result.bondNames[id] || id} +${fmtNum(n)}`).join(' · ')}`}
                >
                  <span>{u.name}{(nameCounts.get(u.name) || 0) > 1 ? ` #${u.uid}` : ''}</span>
                  <b class="mono">+{fmtNum(u.total)}</b>
                  {detailed && <em>{u.bonds.map(([id, n]) => `${result.bondNames[id] || id}+${fmtNum(n)}`).join(' / ')}</em>}
                </span>
              ))}
              {unattributed > 0.05 && <span class="wsxy-unit-chip is-other"><span>未归因</span><b class="mono">+{fmtNum(unattributed)}</b></span>}
            </div>
          )}
          {stageRows.length > 0 && (
            <div class="wsxy-stages">
              <span class="wsxy-stages-label">来源</span>
              {stageRows.map((s) => (
                <span key={s.id} class="wsxy-stage">{STAGE_LABELS[s.id] || s.id}<b class="mono">+{fmtNum(s.total)}</b></span>
              ))}
            </div>
          )}
        </div>
      )}

      <div class="wsxy-changes">
        <div class="wsxy-changes-head">
          摆位调整{changes.length ? ` · ${changes.length} 处` : ''}
        </div>
        {changes.length ? (
          <div class="wsxy-change-list">
            {more.map((line, index) => <div key={index} class="wsxy-change" title={line}>{line}</div>)}
            {!detailed && changes.length > more.length && (
              <div class="wsxy-more-changes">还有 {changes.length - more.length} 处，点「详情」查看全部</div>
            )}
          </div>
        ) : <div class="wsxy-same">与当前摆位相同，无需调整</div>}
      </div>

      {detailed && (
        <div class="wsxy-detail-original">
          <span>原摆位</span>
          <span class="mono">平均漏怪 {fmtNum(result.original.leaks)} · {targeting ? '有效词条' : '平均新增'} {fmtNum(originalGain)} 层</span>
          <span class="mono">单次最多漏 {result.original.worst}</span>
        </div>
      )}

      <div class="wsxy-foot">
        <span>{viewingMateSeat != null ? `观战 ${viewingMateSeat}P · ` : ''}{profileName} · Live 推演 {result.evaluated} 套 × {result.seeds} 次{target}</span>
        {Boolean(result.benchEvaluated) && <span>其中 {result.benchEvaluated} 套含备战区换人</span>}
        {detailed && result.search && (
          <span>退火初筛 {result.search.scored} 套 · 其中 {result.search.submitted} 套进入推演</span>
        )}
        {detailed && result.assumptions.length > 0 && (
          <span class="wsxy-assumption">{result.assumptions.join(' · ')}</span>
        )}
      </div>
    </>
  );
}

function useReference(state: ViewState, remote: WsxyTacticsState | null): [WsxyTacticsState | null, (plan: string | null) => Promise<boolean>] {
  const [pin,setPin]=useState<{value:WsxyTacticsState;at:number}|null>(null);
  const valid=Boolean(pin && remote?.follow && state.phase==='prep' &&
    pin.value.round===state.round && pin.value.seat===state.mySeat &&
    viewingTeammateSeat(state)==null && pin.value.revision===remote.revision);
  useEffect(()=>{
    if(pin && (!valid || remote?.appliedPlan || remote?.status==='error' || remote?.status==='stopped' ||
      (remote?.progress?.done===0 && remote.updatedAt>pin.at)))setPin(null);
  },[pin,valid,remote?.appliedPlan,remote?.status,remote?.updatedAt,remote?.progress?.done]);
  const current=valid?pin!.value:remote;
  const apply=async(plan:string|null)=>{
    if(!current||!Number.isInteger(current.revision))return false;
    const bridge=window.overlayApi ?? window.api;
    if(!bridge?.wsxyTacticsApply)return false;
    let layoutSignature: string | undefined;
    if(plan){
      const selected=current.result?.plans.find(p=>p.key===plan);
      if(!selected||!current.result)return false;
      layoutSignature=overlayBoardSignature(selected.board.map(u=>({id:u.uid,x:u.x,y:u.y,dn:u.dir})));
      setPin({at:Date.now(),value:{...current,status:'ready',appliedPlan:plan,
        result:{...current.result,plans:[selected]}}});
    }else setPin(null);
    try{
      const accepted=await bridge.wsxyTacticsApply(plan,current.revision!,layoutSignature);
      if(!accepted)setPin(null);
      return accepted;
    }catch{setPin(null);return false;}
  };
  return [current,apply];
}

function HeaderControls({ onRerun, onOpenDetail }: { onRerun: () => void; onOpenDetail?: () => void }) {
  return (
    <div class="wsxy-controls">
      <button
        type="button"
        class="ov-btn ov-btn-direct wsxy-icon-btn"
        data-direct-click="1"
        onClick={() => onRerun()}
        title="重新推演当前局面（沿用工作台的档位与锁定）"
      >↻</button>
      {onOpenDetail && (
        <button
          type="button"
          class="ov-btn ov-btn-direct wsxy-detail-btn"
          data-direct-click="1"
          onClick={onOpenDetail}
          title="查看全部推荐与摆位调整"
        >详情</button>
      )}
    </div>
  );
}

export function WsxyTacticsWidget({ state, tactics: remote, assetsBase, onRerun, onOpenDetail,
  showTactics=true,showEquipment=true,showShop=true }: WidgetProps) {
  const [tactics,apply]=useReference(state,remote);
  const ready = usableResult(state, tactics);
  const info = ready ? null : waitingInfo(state, tactics);
  const accent = !ready && (tactics?.status === 'error') ? 'accent-rose' : 'accent-cyan';
  const round = ready ? tactics.round : tactics?.round;
  const profile = ready ? tactics.profile : tactics?.profile;
  const mateSeat = viewingTeammateSeat(state);
  if(!showTactics&&!showEquipment&&!showShop)return null;
  return (
    <div class={`ov-card ov-card-pad ov-pred-card wsxy-card ${accent}`}>
      <div class="ov-row wsxy-head">
        <div class="wsxy-title-group">
          <span class="ov-title">{!showTactics?'战局备战':mateSeat == null ? '战术摆位' : '队友战斗模拟'}</span>
          {round != null && <span class="ov-muted wsxy-round">R{round}{mateSeat != null ? ` · 队友 ${mateSeat}P` : ''}</span>}
        </div>
        {showTactics && <HeaderControls onRerun={onRerun} onOpenDetail={onOpenDetail} />}
      </div>
      {showEquipment && tactics?.intel && tactics.round === state.round && state.phase === 'prep'
        && <WsxyEquipmentTracker intel={tactics.intel} />}
      {showTactics && <BondControls state={state} tactics={tactics} onRerun={onRerun} />}
      {showTactics && (ready
        ? <>
          {tactics.status === 'running' && <StatusBody info={waitingInfo(state,tactics)} />}
          <PlanView appliedPlan={tactics.appliedPlan} onApply={viewingTeammateSeat(state) == null ? apply : undefined} result={tactics.result} round={round} profile={profile} assetsBase={assetsBase} viewingMateSeat={mateSeat} />
        </>
        : <StatusBody info={info!} />)}
      {showShop && <WsxyWaveIntel state={state} tactics={tactics} />}
    </div>
  );
}

export function WsxyTacticsDetail({ state, tactics: remote, assetsBase, onRerun }: {
  state: ViewState;
  tactics: WsxyTacticsState | null;
  assetsBase: string;
  onRerun: (bonds?: string[]) => void;
}) {
  const [tactics,apply]=useReference(state,remote);
  const ready = usableResult(state, tactics);
  const mateSeat = viewingTeammateSeat(state);
  return (
    <div class="wsxy-detail">
      <div class="wsxy-detail-head">
        <strong>战术 摆位推演</strong>
        <HeaderControls onRerun={onRerun} />
      </div>
      <BondControls state={state} tactics={tactics} onRerun={onRerun} />
      {ready ? <PlanView appliedPlan={tactics.appliedPlan} onApply={viewingTeammateSeat(state) == null ? apply : undefined} result={tactics.result} round={tactics.round} profile={tactics.profile} assetsBase={assetsBase} viewingMateSeat={mateSeat} detailed />
        : <StatusBody info={waitingInfo(state, tactics)} />}
      {tactics?.intel && tactics.round === state.round && state.phase === 'prep'
        && <WsxyEquipmentTracker intel={tactics.intel} />}
      <WsxyWaveIntel state={state} tactics={tactics} />
    </div>
  );
}
