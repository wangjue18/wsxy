import { createHash } from 'node:crypto';
export const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
export const number = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
export const string = x => typeof x === 'string' && x.trim() ? x.slice(0, 256) : null;
export const time = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? new Date(x).toISOString() : null;
export function requireThat(condition, message) { if (!condition) throw new Error(message); }
export function recordId(pluginId,input) {
  return createHash('sha256').update(pluginId + '\0' + input).digest('hex');
}
export function makeRecord(pluginId, input, data) {
  return {
    schema: 1,
    id: recordId(pluginId,input),
    pluginId, importedAt: new Date().toISOString(), ...data
  };
}
