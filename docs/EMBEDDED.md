# 内置上游 · Arknights Live

本分支把 Arknights Live 变成 WSYX 自有的可修改上游：源码、构建和打包都在本仓库内完成，最终用户只解压并运行 WSYX，不再下载或配置 `arknights-live.exe`，也不再给自己的 Live 源码打实时导出补丁。

当前实现范围是 **Arknights Live v0.3.1**。StrongholdAssistant 与 ArkDPS 尚未内置，仍按原方式由用户按需配置。

## 源码 fork

- 位置：[upstreams/arknights-live](../upstreams/arknights-live)
- 上游：<https://github.com/c-x-b/arknights-live>，GPL-3.0-or-later
- 固定基线：`d0ad634639818660bf15aa88abaeb30b249950cb`（main，2026-12-24，包版本 0.3.1）
- 上游的 `LICENSE`、`ASSETS.md`、`data/`、`assets/`、`vendor/stronghold-sim/` 等均随源码保留；`node_modules/`、`dist/`、`bin/`、`release/` 由上游 .gitignore 忽略，不入库。

相对上游的唯一行为改动在 `src/main/main.ts` 的 `broadcastLive`：`liveStream.settle()` 后增加可选的 WSYX 只读局面导出钩子。只有同时设置 `WSYX_EXPORT=1` 和 `WSYX_EXPORT_MODULE=<WSYX exporter.cjs 路径>` 时才加载并调用 `publish(engine)`；普通启动 Live 时不产生任何影响。`WSYX_EXPORT_MODULE` 指向 WSYX 自己的 `src/tactics/exporter.cjs`，复用 `snapshot.cjs` 的事前过滤逻辑，只写当前用户目录下的 `.wsyx/current.json`，不写原始网络帧或账号凭据。

另外为内置打包调整了 `electron-builder.yml` 与新增的 `packaging/resources-package.json`：上游原先不把离线首领评测脚本及其依赖的引擎/数据放进安装资源，也不允许发行版直接加载 `resources/dist/engine` 的 CommonJS；fork 把它们作为 extraResources 一并打包，并用一个最小的 `resources/package.json` 固定 CommonJS 作用域，避免 WSYX 被解压到其他 `"type":"module"` 工程目录下时加载失败。这不改变上游运行时逻辑，只补齐内置 sidecar 所需的文件和模块作用域。

以后要修改上游功能（推演、模拟器、采集、界面等），直接改这个 fork 里的源码并重新运行构建即可；不要改 `release/` 或 `dist/` 生成物。

## 构建

前置：Windows x64、Node.js 22+（含 npm）、Visual Studio C++ Build Tools（脚本通过 `vswhere` 自动调用 `vcvars64.bat` 获取 `cl.exe`）。首次构建需要网络安装上游锁定依赖。

```powershell
npm install          # WSYX 自身依赖（含 Electron 运行时）
npm run build:live   # 构建内置 Live fork 并打包为 sidecar 目录
```

`tools/build-live.mjs` 依次执行：

1. 检查 fork 包名与版本为 `arknights-live@0.3.1`；
2. 若 fork 下无 `node_modules` 则运行 `npm ci --no-audit --no-fund`（`-- --reinstall` 可强制重装）；
3. `npm run build`：TypeScript 主进程/引擎/工具 + Vite UI → `dist/`，并确认编译后的 `dist/main/main.js` 含 WSYX 导出钩子；
4. `npm run build:native`：用 MSVC 从 `native/` C 源码编译 `bin/ak-cap.exe`、`ak-win.exe`、`ak-updater.exe`（`-- --skip-native` 可跳过并复用已有产物）；
5. `node scripts/pack.js --dir`：用上游 electron-builder 配置产出 `release/win-unpacked/`，复用 WSYX 的 `node_modules/electron/dist` 运行时；保留上游自带的用户发行裁剪、资源清单等逻辑；
6. 验证 `release/win-unpacked/arknights-live.exe`、`resources/app/dist/engine/engine.js`、数据、模拟器、首领评测脚本与 `resources/dist/engine`、`resources/package.json`、原生工具和 LICENSE 齐全。

常用选项：`npm run build:live -- --reinstall`、`npm run build:live -- --skip-native`、`npm run build:live -- --skip-pack`。

产物目录约 345 MB，重跑构建是增量的。上游 `node_modules` 与产物都被忽略，不会污染提交。

## WSYX 如何找到并使用内置 Live

[src/tactics/embedded.js](../src/tactics/embedded.js) 统一解析：

- 打包态候选：`process.resourcesPath/upstreams/arknights-live`，要求存在 `arknights-live.exe` 与 `resources/app/dist/engine/engine.js` 等完整结构。找到时 `location` 指向包内 exe，`runtime.layout` 由其解析出 `resources/app`、`resources/scripts/sim-spec-builder.mjs`、`resources/vendor/stronghold-sim`。**打包态忽略 `WSYX_LIVE_ROOT`、用户旧配置和任意外部路径；内置缺失时直接报错，不回退到其他 Live。**
- 开发态：`npm start` 时优先使用仓库内 `upstreams/arknights-live` 已构建的 fork；`WSYX_LIVE_ROOT` 只作为开发期对照另一个 Live 源码目录的临时覆盖；两者都没有时才兼容旧的外部配置。

模块管理读取 `embeddedModules()`：内置模块显示「已内置（随 WSYX 分发）」，不显示「选择程序」；启动按钮调用主进程启动包内 `arknights-live.exe`，自动注入 `WSYX_EXPORT=1` 与 `WSYX_EXPORT_MODULE`，并移除从 IDE 继承的 `ELECTRON_RUN_AS_NODE`。内置程序启动后开启只读局面导出，用户在「战术推演 → 跟随实时局面」即可读取；普通运行时不导出。

战术推演的引擎加载、模拟、随机揭晓核对、整局核对与首领联算都走同一份内置引擎目录；实时画面还原仍需要内置 Live 真正连上并处于本席休整期。

## 打包

```powershell
npm run build:live
python tools/package_windows.py
```

[../tools/package_windows.py](../tools/package_windows.py) 现在要求 `upstreams/arknights-live/release/win-unpacked` 完整存在，否则报错并提示先 `npm run build:live`。打包时：

- 把整个 `win-unpacked` 复制到 ZIP 内 `WSYX-v0.3.0-win-x64/resources/upstreams/arknights-live/`；
- 追加 `WSYX-FORK-NOTICE.txt`，说明修改、基线提交、源码与构建位置；
- 校验包内存在内置 exe、引擎、主进程、数据、模拟脚本、首领评测脚本与引擎、vendor 模拟器、原生工具、上游 LICENSE 与说明。

最终用户只需解压一个 ZIP 并运行 `WSYX.exe`。

## 验证

- 普通单元测试新增 `tests/embedded.test.js`：内置解析、元数据、开发态覆盖、打包态拒绝外部路径/环境变量。
- 真实集成测试（使用内置 fork 源码构建）：

```powershell
$env:WSYX_TEST_LIVE = (Resolve-Path upstreams\arknights-live).Path
npm test
Remove-Item Env:WSYX_TEST_LIVE
```

该测试用 V3_1_1 单人和多人匿名回放驱动编译后的引擎做推演/模拟。`WSYX_TEST_LIVE` 只是测试入口，不是 WSYX 运行配置。

- 已做的打包后冒烟：解压新 `dist\WSYX-v0.3.0-win-x64.zip`，在忽略外部 `WSYX_LIVE_ROOT` 且不依赖外部 Live/Node 的条件下启动 `WSYX.exe`，主窗口「WSYX 作战工作台」存活响应；将 `WSYX_TEST_LIVE` 指向解压包内 `resources\upstreams\arknights-live\arknights-live.exe` 运行集成测试，单人/多人回放、预测、摆位、复测、首领联算全部通过；直接以 WSYX 导出环境变量启动包内 `arknights-live.exe`，「Arknights Live」窗口存活响应并写出 `wsyx.feed/1` 文件（无进行中对局时为 `entry:null`）。
- 尚未验证：Windows 游戏实机、内置 Live 实际旁路监听/提权弹窗、实时局面延迟与快速换局、登录/会话等 Live 外围功能。自动化测试不覆盖游戏网络协议。

## 许可与分发注意

内置 fork 仍为 GPL-3.0-or-later。分发包含它的二进制时，需要随附许可证/素材声明并按 GPL 提供对应源码或有效源码获取方式；本分支通过公开仓库的 `upstreams/arknights-live` 源码、固定基线、修改记录和 `WSYX-FORK-NOTICE.txt` 保持对应关系。不要移除上游 LICENSE/ASSETS。ArkDPS 的非商业许可和 StrongholdAssistant 的 GPL 义务仍未处理，因为本阶段未内置它们。
