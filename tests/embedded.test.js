import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { embeddedLive, embeddedModules, resolveLiveLocation } from '../src/tactics/embedded.js';

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wsyx-embedded-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function touch(root, ...parts) {
  const file = join(root, ...parts);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'stub');
}

test('packaged WSYX resolves the pinned built-in Live runtime and exposes its launch metadata', t => {
  const base = temp(t);
  const resources = join(base, 'resources');
  const root = join(resources, 'upstreams', 'arknights-live');
  touch(root, 'arknights-live.exe');
  touch(root, 'resources', 'app', 'dist', 'engine', 'engine.js');
  touch(root, 'resources', 'app', 'data', 'versions.json');
  touch(root, 'resources', 'scripts', 'sim-spec-builder.mjs');
  touch(root, 'resources', 'vendor', 'stronghold-sim', 'server', 'match', 'board.js');
  const live = embeddedLive({ resourcesPath: resources, appRoot: join(base, 'app') });
  assert.equal(live.mode, 'packaged');
  assert.equal(live.version, '0.3.1');
  assert.equal(live.location, join(root, 'arknights-live.exe'));
  assert.equal(live.appExe, live.location);
  assert.deepEqual(embeddedModules({ resourcesPath: resources, appRoot: join(base, 'app') }),
    { 'arknights-live': { version: '0.3.1', canLaunch: true, mode: 'packaged' } });
});

test('incomplete or missing built-in Live is never reported as available', t => {
  const base = temp(t);
  const resources = join(base, 'resources');
  const root = join(resources, 'upstreams', 'arknights-live');
  touch(root, 'arknights-live.exe');
  touch(root, 'resources', 'app', 'dist', 'engine', 'engine.js');
  // Missing scripts, vendor and data: not usable.
  assert.equal(embeddedLive({ resourcesPath: resources, appRoot: join(base, 'app') }), null);
  assert.deepEqual(embeddedModules({ resourcesPath: resources, appRoot: join(base, 'app') }), {});
});

test('development source build prefers the vendored fork and can still target another checkout', t => {
  const base = temp(t);
  const root = join(base, 'app', 'upstreams', 'arknights-live');
  touch(root, 'dist', 'engine', 'engine.js');
  touch(root, 'data', 'versions.json');
  touch(root, 'scripts', 'sim-spec-builder.mjs');
  touch(root, 'vendor', 'stronghold-sim', 'server', 'match', 'board.js');
  touch(root, 'release', 'win-unpacked', 'arknights-live.exe');
  const live = embeddedLive({ resourcesPath: join(base, 'resources'), appRoot: join(base, 'app') });
  assert.equal(live.mode, 'source-build');
  assert.equal(live.location, root);
  assert.equal(live.appExe, join(root, 'release', 'win-unpacked', 'arknights-live.exe'));
  assert.equal(resolveLiveLocation({ embedded: live, configured: 'C:/old/live', env: {}, isPackaged: false }), root);
  assert.equal(resolveLiveLocation({ embedded: live, configured: 'C:/old/live', env: { WSYX_LIVE_ROOT: 'D:/dev/live' }, isPackaged: false }), 'D:/dev/live');
});

test('packaged builds only trust built-in Live and ignore user paths or environment overrides', () => {
  const live = { location: 'C:/bundled/arknights-live.exe' };
  assert.equal(resolveLiveLocation({ embedded: live, configured: 'C:/user/live.exe', env: { WSYX_LIVE_ROOT: 'D:/dev/live' }, isPackaged: true }), live.location);
  assert.equal(resolveLiveLocation({ embedded: null, configured: 'C:/user/live.exe', env: { WSYX_LIVE_ROOT: 'D:/dev/live' }, isPackaged: true }), null);
  assert.equal(resolveLiveLocation({ embedded: null, configured: 'C:/user/live.exe', env: {}, isPackaged: false }), 'C:/user/live.exe');
});
