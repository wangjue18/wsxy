import { useEffect, useState } from 'preact/hooks';
import { enemyData } from '@shared/enemy-intel';
import type { ViewState } from '@shared/types';
import type { WsxyTacticsState, WsxyTacticsWave } from '@shared/wsxy-tactics';

function shopKind(kind: string): string {
  return kind === 'char' ? '干员' : kind === 'item' || kind === 'equipment' ? '装备' : '';
}

function WaveRows({ waves, state }: { waves: WsxyTacticsWave[]; state: ViewState }) {
  return (
    <div class="wsxy-wave-rows">
      {waves.map((w) => {
        const plan = state.wavePlan?.find(p => p.round === w.round);
        const target = (enemyId: string | undefined, name: string) => enemyId
          ? enemyData({ enemyId, name, round: w.round, route: false, isBounty: false }) : {};
        return (
          <div key={w.round} class="wsxy-wave-row">
            <b class="mono">R{w.round}</b>
            <div>
              {w.boss && <span class="wsxy-wave-label" {...target(plan?.boss?.enemyId, w.boss)}>{w.boss}</span>}
              {w.label && w.label !== w.boss && <span class="wsxy-wave-label">{w.label}</span>}
              {w.enemies.map((e, i) => {
                const match = plan?.enemies[i];
                return <span key={i} class="wsxy-wave-enemy" {...target(match?.name === e.name ? match.id : undefined, e.name)}>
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

export function WsxyWaveIntel({ state, tactics, combat = false }: {
  state: ViewState;
  tactics: WsxyTacticsState | null;
  combat?: boolean;
}) {
  const [allWaves, setAllWaves] = useState(false);
  const round = state.round;
  useEffect(() => {
    setAllWaves(false);
  }, [round, combat]);

  const intel = tactics?.intel && tactics.round === round ? tactics.intel : null;
  if (!intel) return null;
  const futureWaves = intel.waves.filter((w) => w.round > round).sort((a, b) => a.round - b.round);
  const shop = combat ? [] : intel.shop || [];

  if ((!combat || !futureWaves.length) && !shop.length) return null;
  const shownWaves = allWaves ? futureWaves : futureWaves.slice(0, 3);
  return (
    <div class="wsxy-intel">
      {shop.length > 0 && (
        <section class="wsxy-intel-section wsxy-shop">
          <div class="wsxy-intel-head">
            <strong>本轮商店</strong>
            <span>{shop.length} 格</span>
          </div>
          <div class="wsxy-shop-list">
            {shop.map((s) => (
              <span key={`${s.i}:${s.n}`} class={`wsxy-shop-chip is-${s.kind || 'other'}${s.sold ? ' is-sold' : ''}`}>
                <span class="wsxy-shop-slot mono">{s.i + 1}</span>
                <span class="wsxy-shop-name">{s.n}</span>
                {s.sold ? <span class="wsxy-shop-sold">已售</span> : <>
                  {shopKind(s.kind) && <span class="wsxy-shop-kind">{shopKind(s.kind)}</span>}
                  {Number.isFinite(s.p) && <b class="wsxy-shop-price mono">{s.p}金</b>}
                </>}
              </span>
            ))}
          </div>
        </section>
      )}
      {combat && futureWaves.length > 0 && (
        <section class="wsxy-intel-section">
          <div class="wsxy-intel-head">
            <strong>后续出怪</strong>
            <span>{futureWaves.length} 波待战</span>
          </div>
          <WaveRows waves={shownWaves} state={state} />
          {futureWaves.length > 3 && (
            <button
              type="button"
              class="wsxy-intel-more"
              data-direct-click="1"
              onClick={() => setAllWaves((v) => !v)}
            >{allWaves ? '收起后续波次' : `展开全部剩余 ${futureWaves.length} 波`}</button>
          )}
        </section>
      )}
    </div>
  );
}
