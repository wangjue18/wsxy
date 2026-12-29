// Local, single-user checkpoint for rebuilding a tactics snapshot after the
// Live process is restarted during the same match.  The per-round 302 packets
// keep the mutable board/shop current, but do not repeat the opening context
// carried by s2c:300.  Nothing here is uploaded.
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = 'wsxy.opening-checkpoint/1';
const MAX_AGE_MS = 30 * 60 * 1000;
const clone = value => JSON.parse(JSON.stringify(value));
const tokensOf = roster => (roster && Array.isArray(roster.chars) ? roster.chars : [])
  .map(c => `${c.entityId}:${c.chess}`);

function allTokens(engine) {
  const all = new Set(tokensOf(engine.roster));
  if (engine.teammateRosters instanceof Map) {
    for (const roster of engine.teammateRosters.values()) for (const t of tokensOf(roster)) all.add(t);
  }
  return all;
}

/** Extract only opening-derived fields. Returns null until the match is fully identified. */
function captureOpening(engine, savedAt = Date.now()) {
  const s = engine && engine.current;
  if (!s || !s.mapId || !s.modeId || !Number.isInteger(s.round) || s.round < 1 ||
      !Number.isInteger(s.mySeat) || s.mySeat < 1 || s.mySeat > 4 ||
      !(engine.playerProfiles instanceof Map) || !engine.playerProfiles.size ||
      !(engine.playerLoadouts instanceof Map) || !engine.playerLoadouts.size ||
      !Array.isArray(s.wavePlan) || !s.wavePlan.length) return null;
  const identity = allTokens(engine);
  if (!identity.size) return null;
  return {
    schema: SCHEMA,
    savedAt,
    seat: s.mySeat,
    gameVersion: s.gameVersion,
    modeId: s.modeId,
    mapId: s.mapId,
    ...(Number.isFinite(engine.matchSeed) ? {matchSeed: engine.matchSeed} : {}),
    profiles: [...engine.playerProfiles].map(([seat, profile]) => [seat, clone(profile)]),
    loadouts: [...engine.playerLoadouts].map(([seat, entries]) => [seat, clone(entries)]),
    wavePlan: clone(s.wavePlan),
    ...(s.plannedBosses ? {plannedBosses: clone(s.plannedBosses)} : {}),
    enemyPoolTypes: Array.isArray(engine.enemyPoolTypes) ? [...engine.enemyPoolTypes] : [],
    enemyPoolFromStart: !!engine.enemyPoolFromStart,
    ...(engine.roundEnemyTypes instanceof Map
      ? {roundEnemyTypes: [...engine.roundEnemyTypes].map(([round, type]) => [round, type])}
      : {}),
    identity: [...identity].sort(),
    rosterTokens: tokensOf(engine.roster).sort(),
    round: s.round,
  };
}

function validCheckpoint(cp) {
  return !!cp && typeof cp === 'object' && cp.schema === SCHEMA &&
    Number.isFinite(cp.savedAt) && Number.isInteger(cp.seat) && cp.seat >= 1 && cp.seat <= 4 &&
    typeof cp.mapId === 'string' && !!cp.mapId && typeof cp.modeId === 'string' && !!cp.modeId &&
    typeof cp.gameVersion === 'string' && Array.isArray(cp.profiles) && cp.profiles.length > 0 &&
    Array.isArray(cp.loadouts) && cp.loadouts.length > 0 && Array.isArray(cp.wavePlan) &&
    cp.wavePlan.length > 0 && Array.isArray(cp.identity) && cp.identity.length > 0;
}

function loadCheckpoint(file) {
  try {
    const cp = JSON.parse(fs.readFileSync(file, 'utf8'));
    return validCheckpoint(cp) ? cp : null;
  } catch { return null; }
}

function saveCheckpoint(file, engine, savedAt = Date.now()) {
  const cp = captureOpening(engine, savedAt);
  if (!cp || !validCheckpoint(cp)) return false;
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  const temp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(cp), {mode: 0o600});
  try { fs.renameSync(temp, file); }
  catch {
    fs.writeFileSync(file, JSON.stringify(cp), {mode: 0o600});
    try { fs.unlinkSync(temp); } catch {}
  }
  return true;
}

/**
 * Repeat arrivals for the same character+entity are stable while a match runs.
 * Requiring fresh overlap (instead of trusting the file's age alone) prevents a
 * checkpoint from a previous match being applied after Live resets its engine.
 */
function matchesCheckpoint(engine, cp, now = Date.now(), maxAge = MAX_AGE_MS) {
  if (!validCheckpoint(cp) || !Number.isFinite(now) || now < cp.savedAt ||
      now - cp.savedAt > maxAge) return false;
  const s = engine && engine.current;
  if (!s || s.mySeat !== cp.seat || s.gameVersion !== cp.gameVersion) return false;
  if (Number.isInteger(s.round) && s.round < 1) return false;
  if (Number.isFinite(engine.matchSeed) && Number.isFinite(cp.matchSeed) &&
      engine.matchSeed !== cp.matchSeed) return false;
  const current = [...allTokens(engine)].sort();
  if (!current.length) return false;
  const known = new Set(cp.identity);
  const overlap = current.filter(t => known.has(t)).length;
  // A same-match restart shortly after the last checkpoint retains most of the
  // four rosters.  One retained card is possible late in a match after many
  // sales, but is not enough evidence to reuse an old map/profile.
  const required = Math.max(1, Math.min(3, Math.ceil(current.length * 0.6)));
  return overlap >= required;
}

/** Restore opening context onto a mid-join engine; current-round fields stay untouched. */
function restoreOpening(engine, cp) {
  if (!validCheckpoint(cp) || !engine || !engine.state) return false;
  engine.state.modeId = cp.modeId;
  engine.state.mapId = cp.mapId;
  if (Number.isFinite(cp.matchSeed)) engine.matchSeed = cp.matchSeed;
  engine.playerProfiles = new Map(cp.profiles.map(([seat, profile]) => [seat, clone(profile)]));
  engine.playerLoadouts = new Map(cp.loadouts.map(([seat, entries]) => [seat, clone(entries)]));
  engine.playerLoadoutByKey = new Map([...engine.playerLoadouts].map(([seat, entries]) =>
    [seat, new Map(entries.map(entry => [entry.chessId, entry]))]));
  engine.state.wavePlan = clone(cp.wavePlan);
  if (cp.plannedBosses) engine.state.plannedBosses = clone(cp.plannedBosses);
  engine.enemyPoolTypes = [...(cp.enemyPoolTypes || [])];
  engine.enemyPoolFromStart = !!cp.enemyPoolFromStart;
  if (Array.isArray(cp.roundEnemyTypes)) engine.roundEnemyTypes = new Map(cp.roundEnemyTypes);
  return true;
}

module.exports = {SCHEMA, MAX_AGE_MS, captureOpening, loadCheckpoint, saveCheckpoint,
  matchesCheckpoint, restoreOpening};
