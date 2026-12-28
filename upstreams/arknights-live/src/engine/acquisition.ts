/**
 * Count newly obtained operators from two authoritative roster snapshots.
 *
 * A roster only exposes surviving entities: the final copy that completes a
 * merge, copies folded into an already auto-merged golden, and a
 * directly granted golden can all appear as "a new golden entity". New entity
 * ids alone therefore cannot distinguish acquisitions from the merge itself.
 *
 * We compare physical copies per base operator instead:
 *   - a new normal entity is one acquisition;
 *   - a new golden with no prior normals is a direct elite grant, except for
 *     mergeNeed=2 operators (星极): a lone new elite there is normally the
 *     immediate merge of two newly obtained copies and counts as two;
 *   - when prior normals disappear into new goldens, the remaining positive
 *     copy-equivalence delta is the number of newly obtained copies that were
 *     absorbed immediately. A pure merge of already-owned copies contributes 0.
 *
 * The caller supplies the game data's family, upgraded and mergeNeed accessors.
 * The unavoidable ambiguity is a sale plus a simultaneous direct golden grant
 * of the same family; the roster-only reading treats removed normals as merged.
 */
export interface AcquisitionMember {
  id: number;
  chess: number;
}

export interface AcquisitionFamilies {
  isElite(chess: number): boolean;
  /** Chess-id family shared by normal and upgraded forms, or null if unknown. */
  baseOf(chess: number): string | number | null;
  /** Copies needed for one elite merge (星极 is 2; most operators are 3). */
  mergeNeed(chess: number): number;
}

export interface AcquisitionBreakdown {
  gained: number;
  normal: number;
  directElite: number;
  /** Newly obtained normal copies that disappeared into a merge in this diff. */
  mergedAcquisitions: number;
  /** New golden entities explained by merging already-owned copies. */
  merges: number;
}

/**
 * Count only acquisitions, never the golden entity produced by a merge.
 * `previous` and `next` must cover every authoritative owned-operator zone
 * that counts as owned for the round.
 */
export function countOperatorAcquisitions(
  previous: readonly AcquisitionMember[],
  next: readonly AcquisitionMember[],
  families: AcquisitionFamilies,
  alreadyCounted?: ReadonlySet<number>,
): AcquisitionBreakdown {
  const oldIds = new Set(previous.map(u => u.id));
  const newById = new Map(next.map(u => [u.id, u]));
  const familyOf = (chess: number): string => {
    const base = families.baseOf(chess);
    return base == null ? `chess:${chess}` : String(base);
  };

  // Work only with newly materialised entities. Surviving ids never count again.
  const addedFamilies = new Map<string, {normal: number; elite: number}>();
  for (const unit of next) {
    if (oldIds.has(unit.id) || alreadyCounted?.has(unit.id)) continue;
    const family = familyOf(unit.chess);
    const row = addedFamilies.get(family) || {normal: 0, elite: 0};
    if (families.isElite(unit.chess)) row.elite += 1;
    else row.normal += 1;
    addedFamilies.set(family, row);
  }

  let gained = 0, normal = 0, directElite = 0, mergedAcquisitions = 0, merges = 0;
  for (const [family, added] of addedFamilies) {
    let removedNormal = 0, survivingOldNormal = 0;
    for (const unit of previous) {
      if (familyOf(unit.chess) === family && !families.isElite(unit.chess)) {
        if (newById.has(unit.id)) survivingOldNormal += 1;
        else removedNormal += 1;
      }
    }

    if (added.elite === 0) {
      normal += added.normal;
      gained += added.normal;
      continue;
    }

    const sampleChess = next.find(u => familyOf(u.chess) === family && families.isElite(u.chess))?.chess
      ?? previous.find(u => familyOf(u.chess) === family)?.chess ?? 0;
    const need = Math.max(2, Math.trunc(families.mergeNeed(sampleChess) || 3));
    // 星极等 2 合 1 干员从零直接观察到新精锐时，两个新副本通常已经合入。
    // 3 合 1 干员从零单独出现精锐仍按可能的直接精锐赠予计 1。
    const instantTwoCopyMerge = need === 2 && removedNormal === 0 && survivingOldNormal === 0 && added.normal === 0;
    const mergeCount = instantTwoCopyMerge
      ? added.elite
      : Math.min(added.elite, Math.ceil(removedNormal / need));
    const direct = added.elite - mergeCount;
    // Of the copies each merge consumed, removedNormal came from the old
    // roster and the remainder are newly obtained copies that vanished into
    // that merge. Surviving new normals (added.normal) count separately and
    // must not be added here as well.
    const absorbed = Math.max(0, mergeCount * need - removedNormal);
    normal += added.normal;
    directElite += direct;
    mergedAcquisitions += absorbed;
    merges += mergeCount;
    gained += added.normal + direct + absorbed;
  }
  return {gained, normal, directElite, mergedAcquisitions, merges};
}

/** Normalize the LiveEngine Roster shape. */
export function rosterMembers(chars: readonly {entityId: number; chess: number}[]): AcquisitionMember[] {
  return chars.map(c => ({id: c.entityId, chess: c.chess}));
}

/** Normalize the CovenantAttributor roster snapshot shape. */
export function attrRosterMembers(snap: {
  board: readonly {id: number; chess: number}[]; bench: readonly {id: number; chess: number}[];
} | null): AcquisitionMember[] {
  if (!snap) return [];
  return [...snap.board, ...snap.bench].map(c => ({id: c.id, chess: c.chess}));
}
