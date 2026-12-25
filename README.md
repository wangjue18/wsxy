# WSYX · 卫戍协议插件融合版

面向《明日方舟》玩家的非官方、模块化本地作战工作台。目标是统一卫戍协议实战情报、阵容规划、战斗统计和历史复盘，并可继续接入其他工具。项目与游戏权利方及上游作者无隶属关系。

## Windows x64 免安装包 · v0.3.0（内置上游分支）

右键 ZIP 选择「全部解压」，再双击文件夹内的 **WSYX.exe**。保留同目录的资源和 DLL。内含 Electron 与从自有 fork 构建的 **Arknights Live v0.3.1**，无需安装 Node.js、无需另行下载或配置 Arknights Live，也无需给上游源码打实时导出补丁。程序未做 Windows 代码签名，配置和历史摘要保存在当前用户目录。

StrongholdAssistant 与 ArkDPS 仍是按需单独配置的外部模块，尚未内置；它们的历史文件导入不要求先安装对应程序。

[Codex 交接说明](docs/HANDOFF.md) 包含已提交阶段、测试方法、已知问题和后续工作。当前源码可使用分阶段阵容计划与关联实战对照，反查随机目标、核对回放结果，并按盟约和漏怪上限筛选方案、独立复测。

安装后直接前往「战术推演 → 打开 Live 回放」，选择 Live 保存的 JSONL 文件。普通回合自动计算三种目标的建议，选择道具使用前的时间点可检查原预测与事后结果。详见[使用说明、实时接入和样例对照](docs/TACTICS.md)。

- **波次和复盘** 整局敌情、装备与干员预留、未来普通波次试打、历史协防情景、结算揭晓。首领联算使用内置 Live 的本地评测脚本，仅限事后复盘。
- **三目标摆位** 使用内置 Live 的模拟引擎，按平均漏怪最少、平均新增盟约层数最高、两者平衡分别推荐。支持原位对照、锁定干员、朝向、三档搜索、取消及并列方案。
- **十类随机效果** 可查看规则确定结果、有条件唯一结果、可选范围和回放观测。未公开的随机选择无法提前保证命中。工作台能一次列出当前阵容里可缩小到唯一结果的目标。
- **实时局面** 在「模块管理 → Arknights Live → 启动内置程序」后，内置 Live 会自动启用本地只读导出，工作台可跟随本席休整期。该能力仍待 Windows 游戏实机、联机时延和快速换局验证。

## 模块与边界

- 一个独立设计的 Windows 桌面工作台。Arknights Live 已内置并由 WSYX 自动定位；另外两个上游仍保留可选的程序选择与启动入口。
- 内置 Arknights Live 是 [upstreams/arknights-live](upstreams/arknights-live) 下的自有 fork，基线为上游 `d0ad634639818660bf15aa88abaeb30b249950cb`（v0.3.1）。主进程只有一处行为改动：供 WSYX 启动时开启的只读导出钩子；另外在打包配置中补充了首领评测脚本、引擎/数据与 CommonJS 作用域文件。详见 [内置上游说明](docs/EMBEDDED.md)。
- Arknights Live JSONL、StrongholdAssistant MatchRecord JSON（单条或数组）、ArkDPS BattleRecord JSON 的历史摘要导入。
- 本地持久化、导入去重、来源标记、伤害/治疗/护盾摘要、每回合资金、手动关联多来源记录。
- 未知与零值分开；没有可靠完整累计采样不计算全程 DPS/HPS。
- 分发包包含修改后的 Arknights Live（GPL-3.0-or-later）及其自带数据/素材，不包含 AlphaArk 原始权重，也不包含 StrongholdAssistant、ArkDPS 的二进制；内置 Live 的旁路监听与 HUD 属于它自己的独立程序，由用户显式启动。WSYX 本身不注入或自动操作游戏。
- 已用 Live V3_1_1 匿名单人、多人回放验证战术逻辑。Windows 实机、实际联机时延和其他上游导出仍待实测。

## 开发运行

建议 Windows 10/11 x64、Node.js 22 或更新版本。

```powershell
git clone https://github.com/wangjue18/wsyx.git
cd wsyx
npm install
npm run build:live   # 首次需要：从 upstreams/arknights-live 编译内置引擎、原生工具并打包 sidecar
npm test
npm run check
npm start
```

`npm run build:live` 需要 Node.js 22+、上游锁定依赖（`npm ci`，安装在其 fork 目录的 node_modules，已被忽略）以及 MSVC C++ 工具链（脚本会通过 vswhere 自动加载 Visual Studio x64 环境）。它依次执行上游 TypeScript/UI 构建、原生工具编译与 electron-builder `--dir` 打包，产物在 `upstreams/arknights-live/release/win-unpacked/`，该目录同样不入库。

开发运行 `npm start` 时，WSYX 会自动把该 fork 的构建产物作为内置 Live 使用；`WSYX_LIVE_ROOT` 仅作为开发期对照其他 Live 源码目录的临时覆盖，打包后的程序完全忽略它和用户旧配置。

StrongholdAssistant 与 ArkDPS 仍需自行从原项目发布页获取，尚未纳入内置构建：

- [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant/releases)
- [ArkDPS](https://github.com/ChildeRolando/ArkDPS/releases)

在模块管理选定对应 exe 并按需启动。它们不会自动启动或提权，工作台也不会验证其是否已连接游戏。内置 Live 的引擎、模拟器与评测脚本来自包内固定可信路径；打包态不再执行用户选择目录中的引擎代码。同时运行重叠监听工具前，请确认各自的资源和权限要求。

在模块管理中导入对应历史文件（每文件最大 64 MiB），随后从历史与复盘中选择记录查看摘要或手动关联。历史摘要中的 Live 记录仅统计帧数与时长，战术页另行读取源文件。StrongholdAssistant 只接受 MatchRecord 结构。ArkDPS 支持 schema_version=1 的基础字段，复杂版本/结算还原尚待实测。导入源文件保持不变，工作台仅保存规范摘要（包括来自源文件的干员名称、阵容名等），不上传历史或认证数据。

## 构建 Windows x64 免安装包

先构建内置 Live（若尚未构建），再使用 Python 3.10 或更新版本运行打包脚本。脚本仅使用标准库，下载并核验固定版本的 Electron Windows 运行时，并把 `release/win-unpacked` 的完整内置 Live 与 WSYX 自身代码一起打进 ZIP；缺少内置产物会直接失败。已有官方压缩包时可追加 `--runtime <文件路径>` 离线构建。构建产物是 `dist/` 下的 ZIP 和 SHA-256 校验文件。升级 Electron 时须同步更新脚本中的官方校验值。

```powershell
npm run build:live
python tools/package_windows.py
```

## 开发文档

- [完整功能清单与阶段路线图](docs/ROADMAP.md)
- [模块架构、数据合同与扩展要求](docs/ARCHITECTURE.md)
- [上游项目与许可边界](docs/UPSTREAMS.md)
- [内置 Arknights Live 的构建、修改与许可说明](docs/EMBEDDED.md)

当前仓库为独立开发工作区；内置 Live 仍受 GPL-3.0-or-later 约束，见其 LICENSE 与修改说明。没有对上游程序进行重新授权，也未内置 StrongholdAssistant、ArkDPS 或任何未授权模型权重。
