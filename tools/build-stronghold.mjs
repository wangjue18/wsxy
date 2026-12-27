#!/usr/bin/env node
// Build the vendored StrongholdAssistant v1.5.0 fork into a self-contained sidecar.
// Prerequisites: Windows x64, Node.js 22+, .NET 8 SDK (set WSXY_DOTNET to dotnet.exe if not on PATH).
// Usage: npm run build:stronghold [-- --reinstall] [-- --skip-restore]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fork = join(root, 'upstreams', 'stronghold-assistant');
const output = join(fork, 'out', 'embed-publish');
const flags = new Set(process.argv.slice(2));
if (flags.has('--help') || flags.has('-h')) {
  console.log('用法：npm run build:stronghold [-- --reinstall] [-- --skip-restore]');
  process.exit(0);
}
function fail(message) { console.error('\n[build:stronghold] ' + message); process.exit(1); }
function run(command, args, { cwd = fork, env = process.env, label = '' } = {}) {
  console.log('\n> ' + (label || [command, ...args].join(' ')));
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit', windowsHide: false });
  if (result.error) fail(result.error.message);
  if (result.status !== 0) fail(`命令失败（退出码 ${result.status}）：${label || command}`);
}
function walk(dir, visit) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, visit); else visit(path, entry.name);
  }
}
if (process.platform !== 'win32') fail('内置 StrongholdAssistant sidecar 目前只支持在 Windows x64 上构建');
if (!existsSync(join(fork, 'StrongholdAssistant.sln')) && !existsSync(join(fork, 'src', 'StrongholdAssistant.Host', 'StrongholdAssistant.Host.csproj'))) {
  fail('未找到源码 fork：upstreams/stronghold-assistant');
}
const props = readFileSync(join(fork, 'Directory.Build.props'), 'utf8');
if (!props.includes('<Version>1.5.0</Version>')) fail('内置构建预期 StrongholdAssistant v1.5.0，请检查上游版本');

const npmCli = process.env.npm_execpath && /npm-cli\.js$/i.test(process.env.npm_execpath)
  ? process.env.npm_execpath
  : join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
if (!existsSync(npmCli)) fail('未找到 npm-cli.js，请确认通过项目安装的 Node.js/npm 运行');
const npm = (args, options = {}) => run(process.execPath, [npmCli, ...args], options);

function findDotnet() {
  const candidates = [process.env.WSXY_DOTNET, process.env.DOTNET_ROOT && join(process.env.DOTNET_ROOT, 'dotnet.exe'),
    join(process.env.ProgramFiles || 'C:\\Program Files', 'dotnet', 'dotnet.exe'),
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'dotnet', 'dotnet.exe')].filter(Boolean);
  const onPath = spawnSync('where', ['dotnet.exe'], { encoding: 'utf8', windowsHide: true });
  if (onPath.status === 0) candidates.push(...onPath.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean));
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    const sdks = spawnSync(candidate, ['--list-sdks'], { encoding: 'utf8', windowsHide: true });
    if (sdks.status === 0 && sdks.stdout.split(/\r?\n/).some(line => /^\d+\.\d+\.\d+/.test(line))) return candidate;
  }
  return null;
}
const dotnet = findDotnet();
if (!dotnet) fail('未找到 .NET SDK。请安装 .NET 8 SDK，或用 WSXY_DOTNET 指向已安装 SDK 的 dotnet.exe');
const dotnetDir = dirname(dotnet);
const env = { ...process.env };
for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') env[key] = [dotnetDir, dirname(process.execPath), env[key]].join(';');
if (!env.Path && !env.PATH) env.Path = [dotnetDir, dirname(process.execPath)].join(';');
delete env.ELECTRON_RUN_AS_NODE;
env.DOTNET_ROOT = dotnetDir;
env.DOTNET_MULTILEVEL_LOOKUP = '0';
env.DOTNET_CLI_TELEMETRY_OPTOUT = '1';
env.DOTNET_NOLOGO = '1';
console.log('[build:stronghold] dotnet=' + dotnet);
const sdks = spawnSync(dotnet, ['--list-sdks'], { encoding: 'utf8', env, windowsHide: true });
if (sdks.status !== 0) fail('无法读取 .NET SDK 列表');
const sdk = sdks.stdout.split(/\r?\n/).filter(Boolean).at(-1).match(/^(\S+)\s+\[(.+)\]$/);
if (!sdk) fail('无法解析 .NET SDK 路径');
const csc = join(sdk[2], sdk[1], 'Roslyn', 'bincore', 'csc.dll');
if (!existsSync(csc)) fail('当前 .NET SDK 缺少 Roslyn 编译器：' + csc);

const ui = join(fork, 'src', 'ui');
if (flags.has('--reinstall')) rmSync(join(ui, 'node_modules'), { recursive: true, force: true });
if (!existsSync(join(ui, 'node_modules', 'vite'))) npm(['ci', '--no-audit', '--no-fund'], { cwd: ui, env });
else console.log('[build:stronghold] 复用已有界面 node_modules（强制重装可加 -- --reinstall）');
npm(['run', 'build'], { cwd: ui, env });
if (!existsSync(join(ui, 'dist', 'index.html'))) fail('界面构建产物缺失');

if (!flags.has('--skip-restore')) {
  run(dotnet, ['restore', 'src/StrongholdAssistant.Host', '-r', 'win-x64', '-p:ReleaseBuild=true'], { env });
}
rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
const app = join(output, 'app');
for (const [project, extra] of [['src/StrongholdAssistant.Host', ['--no-restore']], ['src/StrongholdAssistant.Cli', []]]) {
  run(dotnet, ['publish', project, '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true', ...extra,
    '-p:ReleaseBuild=true', '-p:DebugType=None', '-p:DebugSymbols=false', '-o', app], { env });
}
for (const name of ['data', 'ui']) renameSync(join(app, name), join(output, name));

const framework = join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
run(dotnet, [csc, '/nologo', '/noconfig', '/nostdlib', '/target:winexe', '/platform:x64', '/optimize+', '/deterministic+',
  `/reference:${join(framework, 'mscorlib.dll')}`, `/reference:${join(framework, 'System.dll')}`,
  `/reference:${join(framework, 'System.Windows.Forms.dll')}`, `/win32icon:${join(fork, 'branding', 'icon.ico')}`,
  `/out:${join(output, 'StrongholdAssistant.exe')}`, join(fork, 'src', 'Launcher', 'Launcher.cs')], { env });

const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
run(powershell, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(fork, 'installer', 'CopyLicenses.ps1'),
  '-Publish', output, '-Version', '1.5.0'], { env });
const native = join(app, 'runtimes', 'win-x64', 'native');
for (const name of ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_2.dll', 'msvcp140_atomic_wait.dll', 'msvcp140_codecvt_ids.dll',
  'vcruntime140.dll', 'vcruntime140_1.dll', 'concrt140.dll']) {
  const source = join(process.env.SystemRoot || 'C:\\Windows', 'System32', name);
  if (!existsSync(source)) fail('系统缺少上游随包携带的 VC++ 运行库：' + name);
  cpSync(source, join(native, name));
}

// Same user-distribution trimming as upstream scripts/package.ps1.
const drop = [];
walk(output, (path, name) => {
  if (['.pdb', '.xml'].includes(name.slice(name.lastIndexOf('.'))) || name === 'createdump.exe' ||
      /^opencv_videoio_ffmpeg.*\.dll$/i.test(name)) drop.push(path);
});
for (const path of drop) rmSync(path, { force: true });
for (const entry of readdirSync(join(app, 'runtimes'), { withFileTypes: true })) {
  if (entry.isDirectory() && entry.name !== 'win-x64') rmSync(join(app, 'runtimes', entry.name), { recursive: true, force: true });
}
rmSync(join(app, 'MaaAgentBinary'), { recursive: true, force: true });

const required = ['StrongholdAssistant.exe', 'app/StrongholdAssistant.exe', 'app/sa.exe', 'ui/index.html', 'data/operators.json',
  'app/runtimes/win-x64/native/msvcp140.dll', 'app/runtimes/win-x64/native/vcruntime140.dll', 'app/licenses/SOURCE.txt',
  'LICENSE', 'LICENSE.upstream', 'NOTICE'];
for (const rel of required) if (!existsSync(join(output, rel))) fail('内置 StrongholdAssistant 产物不完整，缺少：' + rel);
let bytes = 0, count = 0;
walk(output, path => { bytes += statSync(path).size; count += 1; });
console.log(`\n[build:stronghold] 完成：${output}（${count} 个文件，${(bytes / 1048576).toFixed(1)} MB）`);
