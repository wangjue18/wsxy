import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { embeddedLive, embeddedStronghold, embeddedUpstream, embeddedModules, resolveLiveLocation } from '../src/tactics/embedded.js';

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

function strongholdTree(root) {
  touch(root, 'StrongholdAssistant.exe');
  touch(root, 'app', 'StrongholdAssistant.exe');
  touch(root, 'app', 'sa.exe');
  touch(root, 'ui', 'index.html');
  touch(root, 'data', 'operators.json');
  touch(root, 'app', 'licenses', 'SOURCE.txt');
}

test('packaged StrongholdAssistant resolves its self-contained built-in sidecar', t => {
  const base = temp(t);
  const resources = join(base, 'resources');
  strongholdTree(join(resources, 'upstreams', 'stronghold-assistant'));
  const info = embeddedStronghold({ resourcesPath: resources, appRoot: join(base, 'app') });
  assert.equal(info.id, 'stronghold-assistant');
  assert.equal(info.version, '1.5.0');
  assert.equal(info.mode, 'bundled');
  assert.equal(info.appExe, join(resources, 'upstreams', 'stronghold-assistant', 'StrongholdAssistant.exe'));
  assert.equal(embeddedUpstream('stronghold-assistant', { resourcesPath: resources, appRoot: join(base, 'app') }).appExe, info.appExe);
});

test('development StrongholdAssistant resolves the vendored self-contained publish output', t => {
  const base = temp(t);
  const root = join(base, 'app', 'upstreams', 'stronghold-assistant');
  strongholdTree(join(root, 'out', 'embed-publish'));
  const info = embeddedStronghold({ resourcesPath: join(base, 'resources'), appRoot: join(base, 'app') });
  assert.equal(info.mode, 'dev-build');
  assert.equal(info.appExe, join(root, 'out', 'embed-publish', 'StrongholdAssistant.exe'));
  // Missing launcher/host files must never be advertised as launchable.
  const partial = join(base, 'partial');
  touch(partial, 'StrongholdAssistant.exe');
  assert.equal(embeddedStronghold({ resourcesPath: join(partial, 'resources'), appRoot: partial }), null);
});

test('vendored Arknights Live fork has upstream online auto-update removed', () => {
  const fork = new URL('../upstreams/arknights-live/', import.meta.url);
  const read = rel => readFileSync(new URL(rel, fork), 'utf8');
  for (const removed of ['src/main/updater.ts', 'ui/shared/updater-ui.ts', 'ui/studio/components/UpdateBar.tsx',
    'ui/studio/components/UpdateNotesModal.tsx', 'native/ak-updater/ak-updater.c', 'scripts/build-updater.js',
    'scripts/publish-update.mjs']) {
    assert.equal(existsSync(new URL(removed, fork)), false, removed + ' should be removed');
  }
  const main = read('src/main/main.ts');
  for (const token of ['UpdaterService', 'updater:check', 'updater:download', 'updater:apply', 'autoUpdateTimer',
    'AK_UPDATE_LATEST_URL', 'AK_UPDATE_URL', 'ak-updater.exe']) {
    assert.equal(main.includes(token), false, 'main.ts still references ' + token);
  }
  assert.ok(main.includes('WSYX_EXPORT_MODULE'), 'WSYX export hook must be kept');
  assert.equal(read('src/main/preload.ts').includes('updater:'), false);
  for (const file of ['ui/studio/StudioApp.tsx', 'ui/studio/career/Career.tsx', 'ui/studio/career/Companion.tsx',
    'ui/studio/types.ts', 'ui/studio/studio.css']) {
    const text = read(file);
    for (const token of ['updater', 'Updater', 'UpdateBar', 'UpdateNotesModal', 'st-update-', '检查更新', '立即更新',
      '重启并更新', '增量更新', '更新公告', '软件更新']) {
      assert.equal(text.includes(token), false, `${file} still references ${token}`);
    }
  }
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.scripts).some(name => /update|updater/i.test(name)), false);
  assert.equal(pkg.scripts.test.includes('test-updater') || pkg.scripts.test.includes('test-publish-update'), false);
  assert.equal(pkg.scripts['build:native'].includes('updater'), false);
  assert.equal(read('electron-builder.yml').includes('ak-updater'), false);
  const paths = read('src/main/paths.ts');
  assert.equal(paths.includes('updaterExe') || paths.includes('updatesDir') || paths.includes('ak-updater'), false);
});
