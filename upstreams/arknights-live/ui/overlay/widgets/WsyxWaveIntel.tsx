import { useEffect, useState } from 'preact/hooks';
import { enemyData } from '@shared/enemy-intel';
import type { ViewState } from '@shared/types';
import type { WsyxTacticsState, WsyxTacticsTip, WsyxTacticsWave } from '@shared/wsyx-tactics';

function roundLabel(rounds: number[]): string {
  return rounds.map((r) => `R${r}`).join('/');
}

function shopKind(kind: string): string {
  return kind === 'char' ? '干员' : kind === 'item' || kind === 'equipment' ? '装备' : '';
}

function WaveRows({ waves, state }: { waves: WsyxTacticsWave[]; state: ViewState }) {
  return (
    <div class="wsyx-wave-rows">
      {waves.map((w) => {
        const plan = state.wavePlan?.find(p => p.round === w.round);
        const target = (enemyId: string | undefined, name: string) => enemyId
          ? enemyData({ enemyId, name, round: w.round, route: false, isBounty: false }) : {};
        return (
          <div key={w.round} class="wsyx-wave-row">
            <b class="mono">R{w.round}</b>
            <div>
              {w.boss && <span class="wsyx-wave-label" {...target(plan?.boss?.enemyId, w.boss)}>{w.boss}</span>}
              {w.label && w.label !== w.boss && <span class="wsyx-wave-label">{w.label}</span>}
              {w.enemies.map((e, i) => {
                const match = plan?.enemies[i];
                return <span key={i} class="wsyx-wave-enemy" {...target(match?.name === e.name ? match.id : undefined, e.name)}>
                  {e.name}<em class="mono">×{e.count}</em>
                </span>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TipBlock({ tip }: { tip: WsyxTacticsTip }) {
  return (
    <div class="wsyx-tip">
      <div class="wsyx-tip-head">
        <span class="wsyx-tip-rounds mono">{roundLabel(tip.rounds)}</span>
        <strong>{tip.reason}</strong>
      </div>
      {tip.advice && <div class="wsyx-tip-advice">{tip.advice}</div>}
      {tip.warnings.map((w) => <div key={w} class="wsyx-tip-warn">{w}</div>)}
      {tip.notes.map((n) => (
        <div key={n.text} class="wsyx-tip-note">
          <b>{roundLabel(n.rounds)}</b> {n.text}
          {n.choices.length > 0 && <span class="wsyx-tip-choices"> · {n.choices.join('、')}</span>}
        </div>
      ))}
      {tip.choices.length > 0 && (
        <div class="wsyx-tip-choices">可留意：{tip.choices.join('、')}</div>
      )}
    </div>
  );
}

/**
 * WYX 后续出怪与针对性建议。备战卡展示建议；进入战斗后由敌情卡接管，
 * 同时展示后续波次——后者此前在 Live 的战斗胶囊里是不存在的。
 */
export function WsyxWaveIntel({ state, tactics, combat = false }: {
  state: ViewState;
  tactics: WsyxTacticsState | null;
  combat?: boolean;
}) {
  const [allWaves, setAllWaves] = useState(false);
  const [allTips, setAllTips] = useState(false);
  const round = state.round;
  useEffect(() => {
    setAllWaves(false);
    setAllTips(false);
  }, [round, combat]);

  const intel = tactics?.intel && tactics.round === round ? tactics.intel : null;
  if (!intel) return null;
  const futureWaves = intel.waves.filter((w) => w.round > round).sort((a, b) => a.round - b.round);
  const from = combat ? round + 1 : round;
  const relevantTips = intel.tips.map((tip, index) => {
    const upcoming = tip.rounds.filter((r) => r >= from);
    return { tip, index, next: upcoming.length ? Math.min(...upcoming) : Number.POSITIVE_INFINITY };
  }).filter((x) => Number.isFinite(x.next))
    .sort((a, b) => a.next - b.next || a.index - b.index)
    .map((x) => x.tip);
  const shop = combat ? [] : intel.shop || [];

  if ((!combat || !futureWaves.length) && !relevantTips.length && !shop.length) return null;
  const shownWaves = allWaves ? futureWaves : futureWaves.slice(0, 3);
  const shownTips = allTips ? relevantTips : relevantTips.slice(0, 2);
  return (
    <div class="wsyx-intel">
      {shop.length > 0 && (
        <section class="wsyx-intel-section wsyx-shop">
          <div class="wsyx-intel-head">
            <strong>本轮商店</strong>
            <span>{shop.length} 格</span>
          </div>
          <div class="wsyx-shop-list">
            {shop.map((s) => (
              <span key={`${s.i}:${s.n}`} class={`wsyx-shop-chip is-${s.kind || 'other'}${s.sold ? ' is-sold' : ''}`}>
                <span class="wsyx-shop-slot mono">{s.i + 1}</span>
                <span class="wsyx-shop-name">{s.n}</span>
                {s.sold ? <span class="wsyx-shop-sold">已售</span> : <>
                  {shopKind(s.kind) && <span class="wsyx-shop-kind">{shopKind(s.kind)}</span>}
                  {Number.isFinite(s.p) && <b class="wsyx-shop-price mono">{s.p}金</b>}
                </>}
              </span>
            ))}
          </div>
        </section>
      )}
      {combat && futureWaves.length > 0 && (
        <section class="wsyx-intel-section">
          <div class="wsyx-intel-head">
            <strong>后续出怪</strong>
            <span>{futureWaves.length} 波待战</span>
          </div>
          <WaveRows waves={shownWaves} state={state} />
          {futureWaves.length > 3 && (
            <button
              type="button"
              class="wsyx-intel-more"
              data-direct-click="1"
              onClick={() => setAllWaves((v) => !v)}
            >{allWaves ? '收起后续波次' : `展开全部剩余 ${futureWaves.length} 波`}</button>
          )}
        </section>
      )}
      {relevantTips.length > 0 && (
        <section class="wsyx-intel-section">
          <div class="wsyx-intel-head">
            <strong>针对性建议</strong>
            <span>{relevantTips.length} 条</span>
          </div>
          {shownTips.map((tip) => <TipBlock key={`${tip.reason}:${tip.rounds.join(',')}`} tip={tip} />)}
          {relevantTips.length > 2 && (
            <button
              type="button"
              class="wsyx-intel-more"
              data-direct-click="1"
              onClick={() => setAllTips((v) => !v)}
            >{allTips ? '收起建议' : `展开全部 ${relevantTips.length} 条建议`}</button>
          )}
        </section>
      )}
    </div>
  );
}
