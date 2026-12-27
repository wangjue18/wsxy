import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { EnemyIntel, HoveredEnemyTarget } from '@shared/enemy-intel';
import type { OverlayBridgeApi } from '@shared/types';
import { enemyIconUrl, handleEnemyIconError, shortEnemyFallbackLabel } from '@shared/enemy-icon';

const numbers = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const fmt = (n: number, unit = '') => Number.isFinite(n) ? numbers.format(n) + unit : '—';

function Attributes({ info }: { info: EnemyIntel }) {
  const hpLabel = { unit: '生命', hits: '生命 · 次数', pool: '共享生命', estimatedPool: '共享生命估算' }[info.hpKind];
  const cells = [
    [hpLabel, fmt(info.hp, info.hpKind === 'hits' ? ' 次' : '')],
    ['攻击', fmt(info.attack)],
    ['防御', fmt(info.defense)],
    ['法抗', fmt(info.resistance)],
    ['移速', fmt(info.speed)],
    ['攻击间隔', info.interval == null ? '无普攻' : fmt(info.interval, ' 秒')],
  ];
  return (
    <>
      <div class="ov-profile-tags">
        <b>{info.flying ? '飞行' : '地面'}</b>
        <span>{info.attackType}</span>
        {info.interval != null && info.range > 0 && <span>射程 {fmt(info.range)} 格</span>}
        <span>重量 {fmt(info.weight)}</span>
        <span>行进 {fmt(info.tilesPerSecond, ' 格/秒')}</span>
      </div>
      <dl>{cells.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd class="mono">{value}</dd></div>
      ))}</dl>
      <h4>特殊机制</h4>
      {info.mechanics.map((line, i) => line === '隐秘核心'
        ? <h4 key={i}>隐秘核心</h4>
        : <p key={i}>{line}</p>)}
      {info.immune.length > 0 && <p class="ov-profile-immune">免疫 {info.immune.join('、')}</p>}
      {!info.mechanics.length && !info.immune.length && <p>暂无机制记录</p>}
      <footer>
        {info.source === 'base' ? '图鉴基础值' : info.source === 'live' ? '本轮词缀估算' : '波次预估'}
        {info.partial && ' · 部分词缀未知'} · 未计战斗中临时增减益
      </footer>
    </>
  );
}

interface Props {
  target: HoveredEnemyTarget;
  lookup: OverlayBridgeApi['enemyIntel'];
  anchor: { current: HTMLElement | null };
  scale: number;
  assetsBase: string;
}

export function EnemyDetails({ target, lookup, anchor, scale, assetsBase }: Props) {
  const card = useRef<HTMLDivElement>(null);
  const [info, setInfo] = useState<EnemyIntel | null | undefined>(undefined);
  const [imageFailed, setImageFailed] = useState(false);
  const { enemyId, round } = target;
  useEffect(() => { setImageFailed(false); }, [enemyId, assetsBase]);
  useEffect(() => {
    let active = true;
    lookup(enemyId, round).then(
      result => { if (active) setInfo(result); },
      () => { if (active) setInfo(null); },
    );
    return () => { active = false; };
  }, [lookup, enemyId, round]);

  // Place the card outside the transformed widget. In particular, adding details
  // must never move R1's bottom-anchored list out from under the cursor.
  useLayoutEffect(() => {
    const el = card.current;
    const box = anchor.current?.firstElementChild;
    if (!el || !box) return;
    const place = () => {
      const rect = box.getBoundingClientRect();
      const gap = 9;
      const right = window.innerWidth - rect.right;
      const leftSide = rect.left > right;
      const size = Math.min(scale, (window.innerHeight - gap * 2) / el.offsetHeight,
        (Math.max(rect.left, right) - gap * 2) / el.offsetWidth);
      const x = leftSide ? rect.left - gap - el.offsetWidth * size : rect.right + gap;
      const y = Math.max(gap, Math.min(rect.top, window.innerHeight - gap - el.offsetHeight * size));
      el.style.transform = `translate(${x}px, ${y}px) scale(${Math.max(0, size)})`;
    };
    place();
    window.addEventListener('resize', place);
    box.addEventListener('transitionend', place);
    return () => {
      window.removeEventListener('resize', place);
      box.removeEventListener('transitionend', place);
    };
  }, [anchor, scale, info, target]);

  return (
    <div ref={card} class="ov-enemy-profile" role="tooltip">
      <header class="ov-enemy-profile-head">
        <div class={`ov-enemy-profile-art${imageFailed ? ' is-missing' : ''}`}>
          {imageFailed
            ? <span aria-hidden="true">{shortEnemyFallbackLabel(target.name, enemyId)}</span>
            : <img src={enemyIconUrl(assetsBase, enemyId)} alt={`${target.name}图像`}
                onError={e => handleEnemyIconError(e.currentTarget as HTMLImageElement, assetsBase, enemyId,
                  () => setImageFailed(true))} />}
        </div>
        <div class="ov-enemy-profile-heading">
          <b class="mono">R{round}</b><strong>{target.name}</strong>
        </div>
      </header>
      {info ? <Attributes info={info} /> : <p>{info === undefined ? '读取属性…' : '该版本暂无此敌人的属性记录'}</p>}
    </div>
  );
}
