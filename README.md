# Arknights Live · 整合版

> r12 发行说明：当前 Windows 包只包含 Arknights Live fork（`arknights-live.exe`）与内置工作台，**不再打包 StrongholdAssistant 程序本体**；下文部分旧段落仍描述早期整合构建，请以 `dist/` 的 r12 产物与 [docs/GPL-COMPLIANCE.md](docs/GPL-COMPLIANCE.md) 为准。GPL/LGPL 对应源码随二进制 zip 以 `wsxy-source-*.zip` 提供。

默认只启动 Arknights Live。现有战术搜索、三目标推荐、备战区换人、独立复测、装备追踪、随机结果分析、历史摘要、阵容计划和跨来源对局关联均由 Live 内置服务提供。无需启动 WSXY.exe 或 StrongholdAssistant.exe。

- 在 Live 主面板或托盘打开“战术与复盘”。
- 开启监听后自动跟随休整期。工作台关闭后，后台推演继续运行。
- 悬浮窗保留敌情、装备追踪、三目标摆位和统计。
- 标准档支持四样本初筛和十二样本精评，先展示暂定推荐，独立复测仍为二十个新种子。
- 点击方案“应用”可固定参考图，手动调阵容期间暂停自动重算，取消后按最新阵容恢复。
- 观战队友只模拟当前阵容，不搜索摆位方案。
- 内置工作台支持 JSONL 回放与 Live、StrongholdAssistant、ArkDPS 历史导入。
- 旧 WSXY 默认目录的摘要在首次启动时复制到 Live 用户目录，原文件保留。

开发启动使用 npm start。Windows 构建使用 npm run build:live，发布归档使用 python tools/package_windows.py。也可在 upstreams/arknights-live 执行 npm run pack:zip。旧工作台开发入口暂留 npm run start:legacy，供迁移对照。

这里整合的是本仓库已实现的功能。三个上游尚未迁移的功能仍见 docs/ROADMAP.md。Windows 游戏内验证与本阶段发布包状态见 docs/HANDOFF.md。

---

# 早期 WSXY 架构记录

面向《明日方舟》玩家的非官方、模块化本地作战工作台。目标是统一卫戍协议实战情报、阵容规划、战斗统计和历史复盘，并可继续接入其他工具。项目与游戏权利方及上游作者无隶属关系。

## Windows x64 免安装包 · v0.3.0（内置上游分支）

右键 ZIP 选择「全部解压」，再双击文件夹内的 **WSXY.exe**。保留同目录的资源和 DLL。内含 Electron、从自有 fork 构建的 **Arknights Live v0.3.1**，以及自包含发布的 **StrongholdAssistant v1.5.0**。无需安装 Node.js 或 .NET，无需另行下载、配置 Arknights Live / StrongholdAssistant，也无需给上游源码打实时导出补丁。程序未做 Windows 代码签名，配置和历史摘要保存在当前用户目录。

ArkDPS 的程序本体未内置（其非商业许可需要先确认是否允许再分发）；打包版只提供已内置的 BattleRecord JSON 历史摘要导入，不再显示下载或配置外部 exe 的入口。

[Codex 交接说明](docs/HANDOFF.md) 包含已提交阶段、测试方法、已知问题和后续工作。当前源码可使用分阶段阵容计划与关联实战对照，反查随机目标、核对回放结果，并按盟约和漏怪上限筛选方案、独立复测。

安装后直接前往「战术推演 → 打开 Live 回放」，选择 Live 保存的 JSONL 文件。普通回合自动计算三种目标的建议，选择道具使用前的时间点可检查原预测与事后结果。详见[使用说明、实时接入和样例对照](docs/TACTICS.md)。

- **波次和复盘** 整局敌情、装备与干员预留、未来普通波次试打、历史协防情景、结算揭晓。首领联算使用内置 Live 的本地评测脚本，仅限事后复盘。
- **三目标摆位** 根据本轮路线、阻挡、治疗、对空和叠层条件快速评分，用模拟退火寻找多人调整方案。内置 Live 推演原位、初筛候选和局部微调，分别推荐保血、叠层、平衡三种摆位。默认允许备战区换人，快速、标准、深入档每套最多换 1、2、3 人。可关闭换人或锁定指定干员。工作台与悬浮窗显示换人步骤和盟约档位变化，支持原位对照、取消和独立复测。
- **十类随机效果** 可查看规则确定结果、有条件唯一结果、可选范围和回放观测。未公开的随机选择无法提前保证命中。工作台能一次列出当前阵容里可缩小到唯一结果的目标。
- **实时局面** 在「模块管理 → Arknights Live → 启动内置程序」后，内置 Live 会自动启用本地只读导出，工作台可跟随本席休整期。该能力仍待 Windows 游戏实机、联机时延和快速换局验证。
- **StrongholdAssistant** 在「模块管理 → StrongholdAssistant → 启动内置程序」直接启动包内自包含程序，使用它自己的窗口进行阵容、商店、路线、图鉴与版面识别等功能；不需要用户寻找 exe 或配置 .NET。它自带的阵容计划、MatchRecord 历史摘要仍按原有方式与 WSXY 对照。

## 模块与边界

- 一个独立设计的 Windows 桌面工作台。Arknights Live 与 StrongholdAssistant 均已内置并由 WSXY 自动定位；ArkDPS 在打包版只保留历史摘要导入。开发运行（非打包态）仍保留可选的外部程序选择与启动入口，供开发者对照。
- 内置 Arknights Live 是 [upstreams/arknights-live](upstreams/arknights-live) 下的自有 fork，基线为上游 `d0ad634639818660bf15aa88abaeb30b249950cb`（v0.3.1）。主进程有两类行为改动：供 WSXY 启动时开启的只读导出钩子，以及移除上游的在线自动/手动更新；另外在打包配置中补充了首领评测脚本、引擎/数据与 CommonJS 作用域文件。详见 [内置上游说明](docs/EMBEDDED.md)。
- 内置 Arknights Live 已移除上游的在线自动/手动更新功能、更新界面与 `ak-updater.exe`：它不会在后台检查、下载或替换自身，只能随新的 WSXY 安装包更新。
- 内置 Arknights Live 默认使用随包的 WinDivert 被动抓包，无需 Npcap；设置中仍可切换到自动回退、Npcap 或 Windows 原生免驱动（ETW）。
- 内置 StrongholdAssistant 是 [upstreams/stronghold-assistant](upstreams/stronghold-assistant) 下的上游 v1.5.0 fork（基线提交 `7deea81f2eca54d3bf0c5391ed3ef67f1a48d981`），保留上游运行时行为，由 .NET 8 SDK 自包含发布并随包携带数据、界面、许可证与 VC++ 运行库。它运行时需要系统 WebView2（Windows 11 自带，Windows 10 通常已装）；在部分机器上按它自己的设置会请求管理员权限以识别/叠加游戏窗口。
- Arknights Live JSONL、StrongholdAssistant MatchRecord JSON（单条或数组）、ArkDPS BattleRecord JSON 的历史摘要导入。
- 本地持久化、导入去重、来源标记、伤害/治疗/护盾摘要、每回合资金、手动关联多来源记录。
- 未知与零值分开；没有可靠完整累计采样不计算全程 DPS/HPS。
- 分发包包含修改后的 Arknights Live（GPL-3.0-or-later）及其数据/素材，以及自包含的 StrongholdAssistant（GPL-3.0-only，含其上游第三方声明）；不包含 ArkDPS 的二进制及源码，也未引入其许可之外的代码。两个内置程序各自的原生窗口、旁路监听或 HUD 属于它们自己的功能，由用户显式点击启动；WSXY 本身不注入或自动操作游戏。
- 已用 Live V3_1_1 匿名单人、多人回放验证战术逻辑。Windows 实机对局、实际联机时延、StrongholdAssistant 识别/覆盖层效果和其他上游导出仍待实测。

## 开发运行

建议 Windows 10/11 x64、Node.js 22 或更新版本；构建内置上游还需要 MSVC C++ 工具链与 .NET 8 SDK。

```powershell
git clone https://github.com/wangjue18/wsxy.git
cd wsxy
npm install
npm run build:upstreams   # 首次需要：构建内置 Live 与 StrongholdAssistant sidecar
npm test
npm run check
npm start
```

- `npm run build:live` 需要 Node.js 22+、上游锁定依赖（`npm ci`，安装在其 fork 目录的 node_modules，已被忽略）以及 MSVC C++ 工具链（脚本通过 vswhere 自动加载 Visual Studio x64 环境）。它执行 TypeScript/UI 构建、原生工具编译与 electron-builder `--dir` 打包，产物在 `upstreams/arknights-live/release/win-unpacked/`，不入库。
- `npm run build:stronghold` 需要 .NET 8 SDK（不在 PATH 时可用 `WSXY_DOTNET` 指向 `dotnet.exe`）、Node.js 22+ 与 Windows x64。它构建 Svelte 界面、`dotnet publish` 自包含宿主和命令行、编译小启动器、复制许可与 VC++ 运行库并裁剪非 Windows 运行时，产物在 `upstreams/stronghold-assistant/out/embed-publish/`，不入库。`npm run build:upstreams` 依次执行两者。
- `npm start` 时 WSXY 会自动使用仓库内两个 fork 的构建产物；`WSXY_LIVE_ROOT` 仅作为开发期对照其他 Live 源码目录的临时覆盖，打包后的程序完全忽略它和用户旧配置。

ArkDPS 的程序本体未内置。打包版隐藏了它的外部程序选择/启动按钮，只保留已内置的历史导入；开发态仍可从原项目发布页按需获取 [ArkDPS](https://github.com/ChildeRolando/ArkDPS/releases) 作为对照，它不会自动启动，工作台也不会验证其是否已连接游戏。最终用户使用打包版不需要下载任何上游 exe。内置 Live 的引擎、模拟器与评测脚本来自包内固定可信路径；打包态不再执行用户选择目录中的引擎代码。

在模块管理中导入对应历史文件（每文件最大 64 MiB），随后从历史与复盘中选择记录查看摘要或手动关联。历史摘要中的 Live 记录仅统计帧数与时长，战术页另行读取源文件。StrongholdAssistant 只接受 MatchRecord 结构。ArkDPS 支持 schema_version=1 的基础字段，复杂版本/结算还原尚待实测。导入源文件保持不变，工作台仅保存规范摘要（包括来自源文件的干员名称、阵容名等），不上传历史或认证数据。

## 构建 Windows x64 免安装包

先构建两个内置上游（若尚未构建），再使用 Python 3.10 或更新版本运行打包脚本。脚本仅使用标准库，下载并核验固定版本的 Electron Windows 运行时，并把内置 Live、内置 StrongholdAssistant 与 WSXY 自身代码一起打进 ZIP；缺少任一内置产物会直接失败。已有官方压缩包时可追加 `--runtime <文件路径>` 离线构建。构建产物是 `dist/` 下的 ZIP 和 SHA-256 校验文件。升级 Electron 时须同步更新脚本中的官方校验值。

```powershell
npm run build:upstreams
python tools/package_windows.py
```

## 开发文档

- [完整功能清单与阶段路线图](docs/ROADMAP.md)
- [模块架构、数据合同与扩展要求](docs/ARCHITECTURE.md)
- [上游项目与许可边界](docs/UPSTREAMS.md)
- [内置上游的构建、修改与许可说明](docs/EMBEDDED.md)
- [GPL / LGPL 对应源码提供说明](docs/GPL-COMPLIANCE.md)

r12 二进制包中实际分发的 GPL/LGPL 组件是 **Arknights Live fork（GPL-3.0-or-later）**、**stronghold-sim（GPL-3.0-or-later）** 与 **WinDivert 2.2.2（LGPL-3.0-or-later / GPL-2.0-or-later）**；发行时必须把 `tools/package_sources.py` 生成的 `wsxy-source-*.zip` 与二进制 zip 一起交付。StrongholdAssistant 程序本体不在 r12 包内。
