// Read-side contract for the WSYX workbench -> Live overlay bridge.
// The producer lives in src/tactics/overlay-live.js (WSYX repository).
export interface WsyxTacticsUnit {
  uid: number;
  name: string;
  x: number;
  y: number;
  dir: number;
  fromSlot?: number;
  charId?: string;
}

export interface WsyxTacticsScore {
  leaks: number;
  worst: number;
  clear: number;
  layers: number;
  effectiveLayers?: number;
  changes: number;
  bondChanges?: Array<{ id: string; from: number; to: number }>;
  byBond: Record<string, number>;
  byUnit?: Record<string, Record<string, number>>;
  byStage?: Record<string, Record<string, number>>;
  board: WsyxTacticsUnit[];
  remaining?: number;
  diagnosis?: {
    kind: string;
    summary: string;
    details: string[];
    topLeaked: Array<{ id: string; name: string; avgCount: number; flying?: boolean }>;
    timeoutRate: number;
  };
}

export interface WsyxTacticsPlan extends WsyxTacticsScore {
  key: 'stack' | 'guard' | 'balance' | 'alternative';
  label: string;
  sameAs?: WsyxTacticsPlan['key'];
}

export interface WsyxTacticsResult {
  simulationOnly?: boolean;
  provisional?: boolean;
  finalists?: number;
  simulations?: number;
  pilotSeeds?: number;
  mapName: string;
  count: number;
  evaluated: number;
  benchEvaluated?: number;
  search?: { scored: number; submitted: number };
  seeds: number;
  targetRound: number | null;
  targetBonds?: string[];
  bondChoices?: string[];
  same: boolean;
  assumptions: string[];
  original: WsyxTacticsScore;
  plans: WsyxTacticsPlan[];
  bondNames: Record<string, string>;
  tiles?: Array<{ x: number; y: number; type: string }>;
  summons?: Array<{ ownerUid: number; x: number; y: number }>;
  unitMeta?: Record<string, { name: string; charId?: string }>;
}

export interface WsyxTacticsWave {
  round: number;
  label: string;
  boss: string;
  enemies: Array<{ name: string; count: number }>;
}

export interface WsyxTacticsTip {
  reason: string;
  advice: string;
  rounds: number[];
  warnings: string[];
  choices: string[];
  notes: Array<{ text: string; rounds: number[]; choices: string[] }>;
}

export interface WsyxTacticsIntel {
  waves: WsyxTacticsWave[];
  tips: WsyxTacticsTip[];
  shop: Array<{ i: number; n: string; kind: string; p?: number; sold?: boolean }>;
  shopTargets?: Array<{ slot: number; name: string; round: number }>;
  equipmentSources?: Array<{ operator: string; items: string[]; reasons: string[] }>;
  equipmentCatalog?: Array<{ name: string; tier: number }>;
}

export type WsyxTacticsStatus = 'waiting' | 'loading' | 'running' | 'ready' | 'error' | 'stopped' | 'inactive';

export interface WsyxTacticsState {
  schema: 'wsyx.overlay-tactics/1';
  updatedAt: number;
  follow: boolean;
  status: WsyxTacticsStatus;
  message?: string;
  revision?: number | null;
  round?: number;
  seat?: number;
  gameVersion?: string;
  profile?: string;
  boardSignature?: string;
  locked?: number[];
  targetBonds?: string[];
  bondChoices?: string[];
  bondNames?: Record<string, string>;
  appliedPlan?: string;
  progress?: { done: number; limit: number; seeds: number; stage?: string };
  result?: WsyxTacticsResult;
  intel?: WsyxTacticsIntel;
}

export interface WsyxStateIdentity {
  round: number;
  mySeat: number | null;
  viewingSeat?: number | null;
  bench?: Array<{ id: number; slot: number }>;
  board: Array<{ id: number; x: number; y: number; dn: number }>;
}

/** Same canonical form as WSYX overlay-live.js boardSignature(). */
export function overlayBoardSignature(board: WsyxStateIdentity['board']): string {
  return board
    .map((u) => [u.id, u.x, u.y, u.dn].join(':'))
    .sort()
    .join('|');
}

/** A result is valid for the currently displayed self board, not merely the same round. */
export function matchesWsyxState(payload: WsyxTacticsState, state: WsyxStateIdentity): boolean {
  const target = state.viewingSeat != null && state.viewingSeat !== state.mySeat ? state.viewingSeat : state.mySeat;
  if (!payload.follow || payload.round !== state.round || payload.seat !== target) return false;
  if (payload.appliedPlan && target === state.mySeat) return true;
  if (payload.boardSignature !== overlayBoardSignature(state.board)) return false;
  // A sale, merge or bench rearrangement can invalidate a swap without moving a board piece.
  return payload.result?.plans.every(plan => plan.board.every(unit => unit.fromSlot == null ||
    state.bench?.some(u => u.id === unit.uid && u.slot === unit.fromSlot))) ?? true;
}
