export interface EnemyIntel {
  source: 'base' | 'live' | 'estimate';
  partial: boolean;
  hp: number;
  hpKind: 'unit' | 'hits' | 'pool' | 'estimatedPool';
  attack: number;
  defense: number;
  resistance: number;
  speed: number;
  tilesPerSecond: number;
  interval: number | null;
  flying: boolean;
  range: number;
  weight: number;
  attackType: string;
  immune: string[];
  mechanics: string[];
}

export interface HoveredEnemyTarget {
  enemyId: string;
  name: string;
  round: number;
  isBounty: boolean;
  route: boolean;
}

// Locked overlays get screen coordinates via overlay:cursor instead of DOM events.
export function enemyData({ enemyId, name, round, isBounty, route }: HoveredEnemyTarget) {
  return {
    'data-enemy-id': enemyId,
    'data-enemy-name': name,
    'data-enemy-round': String(round),
    'data-enemy-bounty': isBounty ? '1' : '0',
    'data-enemy-route': route ? '1' : '0',
  };
}

export function readEnemyTarget(data: DOMStringMap): HoveredEnemyTarget | null {
  const enemyId = data.enemyId;
  const round = Number(data.enemyRound);
  if (!enemyId || !Number.isInteger(round) || round < 1) return null;
  return { enemyId, name: data.enemyName || enemyId, round, isBounty: data.enemyBounty === '1', route: data.enemyRoute === '1' };
}
