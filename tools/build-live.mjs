#!/usr/bin/env node
// Build the vendored Arknights Live fork and package it as the trusted WSYX sidecar.
// Usage: npm run build:live [-- --reinstall] [-- --skip-native] [-- --skip-pack]
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fork = join(root, 'upstreams', 'arknights-live');
const flags = new Set(process.argv.slice(2));
if (flags.has('--help') || flags.has('-h')) {
  console.log('用法：npm run build:live [-- --reinstall] [-- --skip-native] [-- --skip-pack]');
  process.exit(0);
}

function fail(message) {
  console.error('\n[build:live] ' + message);
  process.exit(1);
}

function run(command, args, { cwd = fork, env = process.env, label = '' } = {}) {
  console.log('\n> ' + (label || [command, ...args].join(' ')));
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', windowsHide: false });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail(`命令失败（退出码 ${result.status}）：${label || command}`);
}

if (process.platform !== 'win32') fail('内置 Arknights Live sidecar 目前只支持在 Windows x64 上构建');
if (!existsSync(join(fork, 'package.json'))) fail('未找到源码 fork：upstreams/arknights-live');
const upstreamPackage = JSON.parse(readFileSync(join(fork, 'package.json'), 'utf8'));
if (upstreamPackage.name !== 'arknights-live' || upstreamPackage.version !== '0.3.1') {
  fail('内置构建预期 Arknights Live 0.3.1 fork，请检查上游版本与构建脚本');
}

// npm from the same Node installation that launched this script.
const npmCli = process.env.npm_execpath && /npm-cli\.js$/i.test(process.env.npm_execpath)
  ? process.env.npm_execpath
  : join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
if (!existsSync(npmCli)) fail('未找到 npm-cli.js，请确认通过项目安装的 Node.js/npm 运行');

function npm(args, options = {}) {
  run(process.execPath, [npmCli, ...args], options);
}

const env = { ...process.env };
// Electron worker variables inherited from an IDE or harness must not leak into GUI packaging.
delete env.ELECTRON_RUN_AS_NODE;
const cleanEnv = { ...env };

if (flags.has('--reinstall')) rmSync(join(fork, 'node_modules'), { recursive: true, force: true });
if (!existsSync(join(fork, 'node_modules', 'typescript', 'bin', 'tsc'))) {
  console.log('[build:live] 安装上游 fork 的锁定构建依赖（npm ci）');
  npm(['ci', '--no-audit', '--no-fund'], { env: cleanEnv });
} else {
  console.log('[build:live] 复用已有上游 node_modules（强制重装可加 -- --reinstall）');
}

npm(['run', 'build'], { env: cleanEnv });

const compiledMain = readFileSync(join(fork, 'dist', 'main', 'main.js'), 'utf8');
if (!compiledMain.includes('WSYX_EXPORT_MODULE')) fail('编译后的主进程缺少 WSYX 只读导出钩子');
const updaterTokens = ['UpdaterService', 'updater:check', 'updater:download', 'updater:apply', 'autoUpdateTimer',
  'AK_UPDATE_LATEST_URL', 'update.954642.xyz', 'arknights-live-1312864400', 'ak-updater.exe', '检查更新', '立即更新', '重启并更新', '增量更新'];
function assertNoUpdater(label, text) {
  const hit = updaterTokens.find(token => text.includes(token));
  if (hit) fail(`${label} 仍包含上游自动更新残留：${hit}`);
}
assertNoUpdater('编译后的主进程', compiledMain);

function msvcEnvironment(base) {
  if (spawnSync('where', ['cl.exe'], { env: base, encoding: 'utf8', windowsHide: true }).status === 0) return base;
  const installer = join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!existsSync(installer)) return base;
  const found = spawnSync(installer, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'],
    { encoding: 'utf8', windowsHide: true, env: base });
  const installation = (found.stdout || '').trim().split(/\r?\n/)[0];
  if (!installation) return base;
  const vcvars = join(installation, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat');
  if (!existsSync(vcvars)) return base;
  const helper = join(tmpdir(), `wsyx-vcvars-${process.pid}.cmd`);
  try {
    writeFileSync(helper, `@call "${vcvars}" >nul 2>&1\r\n@set\r\n`, 'ascii');
    const dump = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', helper], { encoding: 'utf8', windowsHide: true, env: base });
    if (dump.status !== 0) return base;
    const merged = { ...base };
    for (const line of dump.stdout.split(/\r?\n/)) {
      const at = line.indexOf('=');
      if (at > 0) merged[line.slice(0, at)] = line.slice(at + 1);
    }
    console.log('[build:live] 已加载 Visual Studio x64 开发环境');
    return merged;
  } finally {
    rmSync(helper, { force: true });
  }
}

if (!flags.has('--skip-native')) {
  const nativeEnv = msvcEnvironment(cleanEnv);
  if (spawnSync('where', ['cl.exe'], { env: nativeEnv, encoding: 'utf8', windowsHide: true }).status !== 0) {
    console.warn('[build:live] 未找到 MSVC / Visual Studio C++ 工具链，原生辅助工具只能复用已有 bin/ 产物');
  }
  npm(['run', 'build:native'], { env: nativeEnv });
}

if (!flags.has('--skip-pack')) {
  const packEnv = { ...cleanEnv };
  const electronDist = join(root, 'node_modules', 'electron', 'dist');
  if (existsSync(join(electronDist, 'electron.exe'))) packEnv.AK_ELECTRON_WIN_DIST = electronDist;
  run(process.execPath, [join(fork, 'scripts', 'pack.js'), '--dir'], { env: packEnv });
}

const output = join(fork, 'release', 'win-unpacked');
const required = [
  'arknights-live.exe',
  join('resources', 'vendor', 'wsyx', 'src', 'desktop', 'live-host.js'),
  join('resources', 'vendor', 'wsyx', 'src', 'desktop', 'live-preload.cjs'),
  join('resources', 'vendor', 'wsyx', 'src', 'tactics', 'worker.js'),
  join('resources', 'app', 'dist', 'engine', 'engine.js'),
  join('resources', 'app', 'data', 'versions.json'),
  join('resources', 'scripts', 'sim-spec-builder.mjs'),
  join('resources', 'scripts', 'enemy-intel.cjs'),
  join('resources', 'scripts', 'validate-boss-sim.mjs'),
  join('resources', 'scripts', 'sim-record-sources.mjs'),
  join('resources', 'dist', 'engine', 'record.js'),
  join('resources', 'package.json'),
  join('resources', 'vendor', 'stronghold-sim', 'server', 'match', 'board.js'),
  join('resources', 'bin', 'ak-cap.exe'),
  join('resources', 'bin', 'ak-win.exe'),
  join('resources', 'bin', 'WinDivert.dll'),
  join('resources', 'bin', 'WinDivert64.sys'),
  join('resources', 'licenses', 'WinDivert-LICENSE.txt'),
  join('resources', 'LICENSE'),
];
for (const rel of required) {
  if (!existsSync(join(output, rel))) fail('内置 Live 打包产物不完整，缺少：' + rel);
}
const sidecar = readFileSync(join(output, 'resources', 'app', 'dist', 'main', 'main.js'), 'utf8');
if (!sidecar.includes('WSYX_EXPORT_MODULE')) fail('内置 Live sidecar 缺少 WSYX 导出钩子');
assertNoUpdater('内置 Live 主进程', sidecar);
for (const rel of [join('resources', 'bin', 'ak-updater.exe'), join('resources', 'app', 'dist', 'main', 'updater.js')]) {
  if (existsSync(join(output, rel))) fail('内置 Live 不应包含上游更新组件：' + rel);
}
function scan(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (/\.(?:js|html|css)$/i.test(entry.name)) assertNoUpdater(path.slice(output.length + 1), readFileSync(path, 'utf8'));
  }
}
scan(join(output, 'resources', 'app', 'dist'));
scan(join(output, 'resources', 'app', 'renderer'));
console.log('\n[build:live] 完成：' + output);
console.log('[build:live] 版本 ' + upstreamPackage.version + '，已包含编译后的主进程、引擎、模拟器、UI 与原生辅助工具；上游自动更新代码与组件已移除');
