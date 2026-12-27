// Locates the trusted upstream components shipped inside WSXY.
// Packaged builds never fall back to user-selected executables or environment paths.
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const embeddedLiveVersion = '0.3.1';
export const embeddedStrongholdVersion = '1.5.0';

const moduleAppRoot = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const has = (root, ...parts) => existsSync(join(root, ...parts));

function sourceBuild(root) {
  return has(root, 'dist', 'engine', 'engine.js') &&
    has(root, 'data', 'versions.json') &&
    has(root, 'scripts', 'sim-spec-builder.mjs') &&
    has(root, 'vendor', 'stronghold-sim', 'server', 'match', 'board.js');
}

function packagedApp(root) {
  return has(root, 'resources', 'app', 'dist', 'engine', 'engine.js') &&
    has(root, 'resources', 'app', 'data', 'versions.json') &&
    has(root, 'resources', 'scripts', 'sim-spec-builder.mjs') &&
    has(root, 'resources', 'vendor', 'stronghold-sim', 'server', 'match', 'board.js');
}

function liveExecutable(root) {
  if (has(root, 'arknights-live.exe')) return join(root, 'arknights-live.exe');
  const devRelease = join(root, 'release', 'win-unpacked', 'arknights-live.exe');
  return existsSync(devRelease) ? devRelease : null;
}

export function liveRootCandidates({ resourcesPath = process.resourcesPath, appRoot = moduleAppRoot } = {}) {
  const candidates = [];
  if (resourcesPath) candidates.push(join(resourcesPath, 'upstreams', 'arknights-live'));
  candidates.push(join(appRoot, 'upstreams', 'arknights-live'));
  return [...new Set(candidates.map(path => resolve(path)))];
}

export function embeddedLive(options = {}) {
  for (const root of liveRootCandidates(options)) {
    if (sourceBuild(root)) {
      return { id: 'arknights-live', version: embeddedLiveVersion, mode: 'source-build',
        root, location: root, appExe: liveExecutable(root) };
    }
    const exe = join(root, 'arknights-live.exe');
    if (packagedApp(root) && existsSync(exe)) {
      return { id: 'arknights-live', version: embeddedLiveVersion, mode: 'packaged',
        root, location: exe, appExe: exe };
    }
  }
  return null;
}

function strongholdAt(root, mode) {
  const exe = join(root, 'StrongholdAssistant.exe');
  if (!existsSync(exe) ||
      !has(root, 'app', 'StrongholdAssistant.exe') ||
      !has(root, 'app', 'sa.exe') ||
      !has(root, 'ui', 'index.html') ||
      !has(root, 'data', 'operators.json') ||
      !has(root, 'app', 'licenses', 'SOURCE.txt')) return null;
  return { id: 'stronghold-assistant', version: embeddedStrongholdVersion, mode, root, location: exe, appExe: exe };
}

export function embeddedStronghold({ resourcesPath = process.resourcesPath, appRoot = moduleAppRoot } = {}) {
  const roots = [];
  const bundled = resourcesPath ? resolve(resourcesPath, 'upstreams', 'stronghold-assistant') : null;
  if (bundled) roots.push(bundled);
  roots.push(join(appRoot, 'upstreams', 'stronghold-assistant', 'out', 'embed-publish'));
  roots.push(join(appRoot, 'upstreams', 'stronghold-assistant'));
  for (const root of roots.map(path => resolve(path))) {
    const info = strongholdAt(root, root === bundled ? 'bundled' : 'dev-build');
    if (info) return info;
  }
  return null;
}

export function embeddedUpstream(id, options = {}) {
  if (id === 'arknights-live') return embeddedLive(options);
  if (id === 'stronghold-assistant') return embeddedStronghold(options);
  return null;
}

export function embeddedModules(options = {}) {
  const modules = {};
  const live = embeddedLive(options);
  if (live) modules['arknights-live'] = { version: live.version, canLaunch: !!live.appExe, mode: live.mode };
  const stronghold = embeddedStronghold(options);
  if (stronghold) modules['stronghold-assistant'] = { version: stronghold.version, canLaunch: !!stronghold.appExe, mode: stronghold.mode };
  return modules;
}

export function resolveLiveLocation({ configured, env = process.env, isPackaged = false, embedded = embeddedLive() } = {}) {
  // Development-only override for comparing against another local Live checkout.
  if (!isPackaged && env?.WSXY_LIVE_ROOT) return env.WSXY_LIVE_ROOT;
  if (embedded?.location) return embedded.location;
  if (isPackaged) return null;
  return configured || null;
}
