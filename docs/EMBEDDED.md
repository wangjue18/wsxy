# 当前发布 · Live 单应用

常规启动不再需要旧工作台或 StrongholdAssistant 的可执行文件。Live 主面板和托盘提供“战术与复盘”入口，主进程管理后台 Session。规范模块位于仓库 src，构建时复制到 Live 的 vendor/wsxy，发布时写入 resources/vendor/wsxy，更新清单将它归入 core。

Windows 执行 npm run build:live 构建 Live，然后 python tools/package_windows.py 只归档 Live 的 win-unpacked。npm run pack:live 也可直接生成 Live ZIP。旧 npm run start:legacy 与 build:legacy-upstreams 仅供开发对照，不属于默认交付流程。本阶段没有生成可供下载的 Windows 发布包。

下文是迁移前的嵌入式上游构建记录。

# 内置上游 · Arknights Live 与 StrongholdAssistant

本分支把 Arknights Live 与 StrongholdAssistant 都变成 WSXY 自有的可修改上游：源码、构建和打包都在本仓库内完成，最终用户只解压并运行 WSXY，不再下载或配置 `arknights-live.exe`、`StrongholdAssistant.exe`，不再安装 Node.js/.NET，也不再给自己的 Live 源码打实时导出补丁。

当前实现范围是 **Arknights Live v0.3.1** 与 **StrongholdAssistant v1.5.0**。ArkDPS 的程序本体尚未内置（非商业许可是否允许随包再分发需另行确认）；打包版仅提供已内置的 BattleRecord 历史摘要导入，隐藏 ArkDPS 外部程序选择/启动入口，最终用户不需要下载任何 exe。开发态仍保留可选外部入口。

## 源码 fork

- 位置：[upstreams/arknights-live](../upstreams/arknights-live)
- 上游：<https://github.com/c-x-b/arknights-live>，GPL-3.0-or-later
- 固定基线：`d0ad634639818660bf15aa88abaeb30b249950cb`（main，2026-12-24，包版本 0.3.1）
- 上游的 `LICENSE`、`ASSETS.md`、`data/`、`assets/`、`vendor/stronghold-sim/` 等均随源码保留；`node_modules/`、`dist/`、`bin/`、`release/` 由上游 .gitignore 忽略，不入库。

工作台通过 Live 悬浮窗展示三目标推荐、预告波次与针对性建议。展开详情可分别查看退火初筛和 Live 推演数量。悬浮窗读取本机的 `wsxy.overlay-tactics/1` 摘要，计算仍由 WSXY 工作进程完成。

局面导出改动在 `src/main/main.ts` 的 `broadcastLive`：`liveStream.settle()` 后增加可选的 WSXY 只读局面导出钩子。只有同时设置 `WSXY_EXPORT=1` 和 `WSXY_EXPORT_MODULE=<WSXY exporter.cjs 路径>` 时才加载并调用 `publish(engine)`；普通启动 Live 时不产生任何影响。`WSXY_EXPORT_MODULE` 指向 WSXY 自己的 `src/tactics/exporter.cjs`，复用 `snapshot.cjs` 的事前过滤逻辑，只写当前用户目录下的 `.wsxy/current.json`，不写原始网络帧或账号凭据。

行为改动一：在 `src/main/main.ts` 的 `broadcastLive` 中，`liveStream.settle()` 后增加可选的 WSXY 只读局面导出钩子。只有同时设置 `WSXY_EXPORT=1` 和 `WSXY_EXPORT_MODULE=<WSXY exporter.cjs 路径>` 时才加载并调用 `publish(engine)`；普通启动 Live 时不产生任何影响。`WSXY_EXPORT_MODULE` 指向 WSXY 自己的 `src/tactics/exporter.cjs`，复用 `snapshot.cjs` 的事前过滤逻辑，只写当前用户目录下的 `.wsxy/current.json`，不写原始网络帧或账号凭据。

行为改动二：移除上游的在线自动更新与手动更新功能。内置 sidecar 由 WSXY 的构建/发布流程更新，不能在内部拉取上游新版本覆盖自己。该改动包括：主进程不再导入或实例化 `UpdaterService`，不再读取 `AK_UPDATE_URL`/`AK_UPDATE_LATEST_URL`，移除启动后 4 秒的静默检查、下载/暂存/重启替换、更新相关 IPC 与退出清理；preload、Studio 类型、设置里的「软件更新」行、顶栏更新条、更新公告弹窗及对应状态处理全部删除；源码删除 `src/main/updater.ts`、`ui/shared/updater-ui.ts`、`ui/studio/components/UpdateBar.tsx`、`UpdateNotesModal.tsx`；`native/ak-updater/`、`scripts/build-updater.js`、`publish-update.mjs`、相关测试及 `package.json` 的 `build:updater`/`publish:update*` 脚本移除；`build:native` 只编译 `ak-cap.exe` 与 `ak-win.exe`，`electron-builder.yml` 不再打包 `ak-updater.exe`，`paths.ts` 删除 `updaterExe`/`updatesDir` 字段。`tools/build-live.mjs` 在构建和打包后验证产物不含 updater 文件、更新服务符号、更新接口或更新源 URL，且仍保留 WSXY 导出钩子；`tools/package_windows.py` 同样拒绝包含已移除更新组件的产物。

另外为内置打包调整了 `electron-builder.yml` 与新增的 `packaging/resources-package.json`：上游原先不把离线首领评测脚本及其依赖的引擎/数据放进安装资源，也不允许发行版直接加载 `resources/dist/engine` 的 CommonJS；fork 把它们作为 extraResources 一并打包，并用一个最小的 `resources/package.json` 固定 CommonJS 作用域，避免 WSXY 被解压到其他 `"type":"module"` 工程目录下时加载失败。这不改变上游运行时逻辑，只补齐内置 sidecar 所需的文件和模块作用域。

以后要修改上游功能（推演、模拟器、采集、界面等），直接改这个 fork 里的源码并重新运行构建即可；不要改 `release/` 或 `dist/` 生成物。

## 构建

前置：Windows x64、Node.js 22+（含 npm）、Visual Studio C++ Build Tools（脚本通过 `vswhere` 自动调用 `vcvars64.bat` 获取 `cl.exe`）。首次构建需要网络安装上游锁定依赖。

```powershell
npm install          # WSXY 自身依赖（含 Electron 运行时）
npm run build:live   # 构建内置 Live fork 并打包为 sidecar 目录
```

`tools/build-live.mjs` 依次执行：

1. 检查 fork 包名与版本为 `arknights-live@0.3.1`；
2. 若 fork 下无 `node_modules` 则运行 `npm ci --no-audit --no-fund`（`-- --reinstall` 可强制重装）；
3. `npm run build`：TypeScript 主进程/引擎/工具 + Vite UI → `dist/`，并确认编译后的 `dist/main/main.js` 含 WSXY 导出钩子；
4. `npm run build:native`：用 MSVC 从 `native/` C 源码编译 `bin/ak-cap.exe`、`ak-win.exe`（`-- --skip-native` 可跳过并复用已有产物；不再编译已移除的 `ak-updater.exe`）；
5. `node scripts/pack.js --dir`：用上游 electron-builder 配置产出 `release/win-unpacked/`，复用 WSXY 的 `node_modules/electron/dist` 运行时；保留上游自带的用户发行裁剪、资源清单等逻辑；
6. 验证 `release/win-unpacked/arknights-live.exe`、`resources/app/dist/engine/engine.js`、数据、模拟器、首领评测脚本与 `resources/dist/engine`、`resources/package.json`、原生工具和 LICENSE 齐全。

常用选项：`npm run build:live -- --reinstall`、`npm run build:live -- --skip-native`、`npm run build:live -- --skip-pack`。

产物目录约 345 MB，重跑构建是增量的。上游 `node_modules` 与产物都被忽略，不会污染提交。

## WSXY 如何找到并使用内置 Live

[src/tactics/embedded.js](../src/tactics/embedded.js) 统一解析：

- 打包态候选：`process.resourcesPath/upstreams/arknights-live`，要求存在 `arknights-live.exe` 与 `resources/app/dist/engine/engine.js` 等完整结构。找到时 `location` 指向包内 exe，`runtime.layout` 由其解析出 `resources/app`、`resources/scripts/sim-spec-builder.mjs`、`resources/vendor/stronghold-sim`。**打包态忽略 `WSXY_LIVE_ROOT`、用户旧配置和任意外部路径；内置缺失时直接报错，不回退到其他 Live。**
- 开发态：`npm start` 时优先使用仓库内 `upstreams/arknights-live` 已构建的 fork；`WSXY_LIVE_ROOT` 只作为开发期对照另一个 Live 源码目录的临时覆盖；两者都没有时才兼容旧的外部配置。

模块管理读取 `embeddedModules()`：内置模块显示「已内置（随 WSXY 分发）」，不显示「选择程序」；启动按钮调用主进程启动包内 `arknights-live.exe`，自动注入 `WSXY_EXPORT=1` 与 `WSXY_EXPORT_MODULE`，并移除从 IDE 继承的 `ELECTRON_RUN_AS_NODE`。内置程序启动后开启只读局面导出，用户在「战术推演 → 跟随实时局面」即可读取；普通运行时不导出。

战术推演的引擎加载、模拟、随机揭晓核对、整局核对与首领联算都走同一份内置引擎目录；实时画面还原仍需要内置 Live 真正连上并处于本席休整期。

## 打包

```powershell
npm run build:live
python tools/package_windows.py
```

[../tools/package_windows.py](../tools/package_windows.py) 现在要求 `upstreams/arknights-live/release/win-unpacked` 完整存在，否则报错并提示先 `npm run build:live`。打包时：

- 把整个 `win-unpacked` 复制到 ZIP 内 `WSXY-v0.3.0-win-x64/resources/upstreams/arknights-live/`；
- 追加 `WSXY-FORK-NOTICE.txt`，说明修改、基线提交、源码与构建位置；
- 校验包内存在内置 exe、引擎、主进程、数据、模拟脚本、首领评测脚本与引擎、vendor 模拟器、原生工具、上游 LICENSE 与说明。

最终用户只需解压一个 ZIP 并运行 `WSXY.exe`。

## 验证

- 普通单元测试新增 `tests/embedded.test.js`：内置解析、元数据、开发态覆盖、打包态拒绝外部路径/环境变量。
- 真实集成测试（使用内置 fork 源码构建）：

```powershell
$env:WSXY_TEST_LIVE = (Resolve-Path upstreams\arknights-live).Path
npm test
Remove-Item Env:WSXY_TEST_LIVE
```

该测试用 V3_1_1 单人和多人匿名回放驱动编译后的引擎做推演/模拟。`WSXY_TEST_LIVE` 只是测试入口，不是 WSXY 运行配置。

- 已做的打包后冒烟：解压新 `dist\WSXY-v0.3.0-win-x64.zip`，在忽略外部 `WSXY_LIVE_ROOT` 且不依赖外部 Live/Node 的条件下启动 `WSXY.exe`，主窗口「WSXY 作战工作台」存活响应；将 `WSXY_TEST_LIVE` 指向解压包内 `resources\upstreams\arknights-live\arknights-live.exe` 运行集成测试，单人/多人回放、预测、摆位、复测、首领联算全部通过；直接以 WSXY 导出环境变量启动包内 `arknights-live.exe`，「Arknights Live」窗口存活响应并写出 `wsxy.feed/1` 文件（无进行中对局时为 `entry:null`）。
- 尚未验证：Windows 游戏实机、内置 Live 实际旁路监听/提权弹窗、实时局面延迟与快速换局、登录/会话等 Live 外围功能。自动化测试不覆盖游戏网络协议。

## 许可与分发注意

内置 Live fork 仍为 GPL-3.0-or-later。分发包含它的二进制时，需要随附许可证/素材声明并按 GPL 提供对应源码或有效源码获取方式；本分支通过公开仓库的 `upstreams/arknights-live` 源码、固定基线、修改记录和 `WSXY-FORK-NOTICE.txt` 保持对应关系。不要移除上游 LICENSE/ASSETS。ArkDPS 的非商业许可仍未处理，因为本分支未内置它。

# 内置上游 · StrongholdAssistant

## 源码 fork 与范围

- 位置：[upstreams/stronghold-assistant](../upstreams/stronghold-assistant)
- 上游：<https://github.com/LBEILC/StrongholdAssistant>，GPL-3.0-only；第三方声明与历史贡献见上游 `LICENSE.upstream` / `NOTICE` / `ASSETS.md`。
- 固定基线：`7deea81f2eca54d3bf0c5391ed3ef67f1a48d981`（main，`Release v1.5.0`）。
- 纳入了构建与运行所需的源码：`src/ASPAssistant.Core`、`StrongholdAssistant.Host`、`StrongholdAssistant.Cli`、`Launcher`、`replay`、`ui`、`plaza`（界面共享模块），以及 `data/`、`branding/`、`installer/licenses/`、`installer/CopyLicenses.ps1`、`LICENSE`、`NOTICE` 等。未纳入上游的 `StrongholdAssistant.Tests`（约 150 MB 测试资产）、`site`、`installer` 安装器源码及 `.github` 展示图；官方安装器不参与自包含 sidecar 的构建。
- 不改变上游运行时行为；新增的 `upstreams/stronghold-assistant/.gitignore` 只用于忽略生成物。发布程序内的 GPL 源码对应关系由本仓库该目录、固定基线及打包内的 `WSXY-FORK-NOTICE.txt` / `app/licenses/SOURCE.txt` 说明。

## 构建

`tools/build-stronghold.mjs`（`npm run build:stronghold`）需要 Windows x64、Node.js 22+ 与 .NET 8 SDK。SDK 不在 PATH 时设置 `WSXY_DOTNET` 指向 `dotnet.exe`。该脚本复用上游 `scripts/package.ps1` 的发布步骤但不运行上游 150 MB 测试套件：

1. 在 `src/ui` 执行 `npm ci`（锁文件固定）与 `npm run build`（Vite + Svelte 5）；
2. `dotnet restore src/StrongholdAssistant.Host -r win-x64 -p:ReleaseBuild=true`；
3. 用 `dotnet publish --self-contained true -r win-x64` 分别发布 Host 与 CLI 到 `out/embed-publish/app`（携带 .NET 8 运行时与转换到 win-x64 的原生依赖）；
4. 把 `app/data`、`app/ui` 移到发布根，用 SDK 自带 Roslyn 编译 `src/Launcher/Launcher.cs` 为 `StrongholdAssistant.exe` 小启动器；
5. 调用上游 `installer/CopyLicenses.ps1` 收集许可证/第三方声明/源码说明，复制系统已安装的 x64 VC++ 运行库，删除 PDB/XML、`createdump.exe`、无关平台运行时、Maa 其它平台二进制与 ffmpeg 视频插件；
6. 验证启动器、自包含宿主、CLI、界面、数据与许可文件齐全，输出到 `out/embed-publish/`（约 440 MB，5234 个文件，被忽略不入库）。

## 运行时解析与集成

- [src/tactics/embedded.js](../src/tactics/embedded.js) 的 `embeddedStronghold()`：打包态只解析 `resources/upstreams/stronghold-assistant/StrongholdAssistant.exe` 及其 `app/StrongholdAssistant.exe`、`app/sa.exe`、`ui/index.html`、`data/operators.json`、`app/licenses/SOURCE.txt`；开发态解析 `upstreams/stronghold-assistant/out/embed-publish/`。任一必需项缺失即视为不可用。
- `embeddedModules()` 现在为 `arknights-live` 与 `stronghold-assistant` 同时返回内置元数据。模块管理对两者都显示「已内置（随 WSXY 分发）」并隐藏「选择程序」；`main.js` 的 `choose-exe` 拒绝为内置模块选择外部程序，`launch` 使用包内固定 exe，删除继承的 `ELECTRON_RUN_AS_NODE`，不传递 Live 的导出环境给其他程序。
- 点击「启动内置程序」启动自包含 `StrongholdAssistant.exe` 启动器，它再启动 `app/StrongholdAssistant.exe` 宿主。完整 WPF/WebView2 窗口、阵容/商店/路线/图鉴/识别等功能由内置程序自己的界面提供；WSXY 不会自动下载、不会把业务快照发给外部网络，也不把它的功能伪装成已经原生重写。它的数据目录仍按上游设计位于用户 `%APPDATA%`。
- 运行时需要系统 WebView2（Windows 11 自带；Windows 10 通常已安装，缺失时上游会提示）。上游默认配置 `RunAsAdmin` 可能请求提升权限以便读取/覆盖游戏窗口，这是内置程序自己的行为，WSXY 不自动提权。
- 与上游相比 WSXY 目前只负责显式启动，不接管关闭与托盘生命周期；用户可像使用普通程序一样关闭/退出它。若要“由 WSXY 统一停止”和直接嵌入统一界面，属于后续原生重写/生命周期增强，不在本次内置范围。

## 打包与验证

- `tools/package_windows.py` 在打包时必须找到 `out/embed-publish`，把全部文件放入 `resources/upstreams/stronghold-assistant/`，写入 `WSXY-FORK-NOTICE.txt`，并校验启动器、宿主、CLI、界面、VC++ 运行库、许可与源码说明存在。缺少时会失败并提示先运行 `npm run build:stronghold`。
- 自动化：`tests/embedded.test.js` 新增打包态/开发态解析、缺文件不可用、元数据解析用例。
- 移除自动更新回归：`tests/embedded.test.js` 额外断言 fork 源文件/脚本/配置中不再含更新服务、更新界面或 updater 原生构建，且 WSXY 导出钩子仍在；`npm run build:live -- --skip-native` 的产物扫描确认 `release/win-unpacked` 中没有 `ak-updater.exe`、`dist/main/updater.js`、更新服务符号、更新 IPC 或更新源域名。
- 本机验证：从 vendored fork 用全新 .NET 8.0.428 SDK 构建成功；最终 ZIP 解压后 `embeddedModules({resourcesPath})` 返回两个模块均为 `canLaunch:true`，SA 为 `mode:"bundled"`；启动解压包内的 `resources/upstreams/stronghold-assistant/StrongholdAssistant.exe`，宿主进程响应正常，窗口标题为「高效雅雅·卫戍协议助手」，WebView2 界面加载成功（日志显示导航完成并返回干员/装备等各目录数量）。
- 注意：测试机器上该程序检测到 `RunAsAdmin` 设置后以提升权限运行，普通权限命令行无法结束它；本次测试进程已通过 WMI 终止。真实游戏识别/覆盖/自动操作未在本次冒烟中验证，UI 黑屏截图只是权限隔离的截图表现，日志证明 WebView2 已加载。
- 许可：StrongholdAssistant 为 GPL-3.0-only。对外分发自包含二进制须履行 GPL 源码与许可义务；其数据/模型/素材按上游 NOTICE/ASSETS 说明使用，不擅自添加 AlphaArk 原始权重。ArkDPS 仍未处理或内置。

## 打包态的 ArkDPS 呈现

`main.js` 在主进程 `app.isPackaged` 为真时把 `packaged:true` 放进界面 state。`renderer.js` 对 `ark-dps` 且未内置的模块在打包态显示「历史导入已内置 · 独立程序未内置（可选）」：保留「导入历史」按钮，不再显示「选择程序」「启动上游」或「未配置上游程序」。历史解析与摘要代码仍是 WSXY 自有实现，不依赖 ArkDPS 安装。开发态 `packaged:false` 时保持原有外部入口。
