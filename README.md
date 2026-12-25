# WSYX · 卫戍协议插件融合版

面向《明日方舟》玩家的非官方、模块化本地作战工作台。目标是统一卫戍协议实战情报、阵容规划、战斗统计和历史复盘，并可继续接入其他工具。项目与游戏权利方及上游作者无隶属关系。

## 当前阶段 · 0.3.0 开发快照

[Codex 交接说明](docs/HANDOFF.md) 包含已提交阶段、测试方法、已知问题和后续工作。当前源码可使用分阶段阵容计划与关联实战对照，反查随机目标、核对回放结果，并按盟约和漏怪上限筛选方案、独立复测。尚未发布 Windows 安装包。

在「模块管理」选择可信的 arknights-live.exe 后，前往「战术推演 → 打开 Live 回放」，选择 Live 保存的 JSONL 文件。普通回合自动计算三种目标的建议，选择道具使用前的时间点可检查原预测与事后结果。详见[使用说明、实时接入和样例对照](docs/TACTICS.md)。

- **波次和复盘** 整局敌情、装备与干员预留、未来普通波次试打、历史协防情景、结算揭晓。首领联算需 Live 源码构建，仅限事后复盘。
- **三目标摆位** 使用本机 Live 的模拟引擎，按平均漏怪最少、平均新增盟约层数最高、两者平衡分别推荐。支持原位对照、锁定干员、朝向、三档搜索、取消及并列方案。
- **十类随机效果** 可查看规则确定结果、有条件唯一结果、可选范围和回放观测。未公开的随机选择无法提前保证命中。工作台能一次列出当前阵容里可缩小到唯一结果的目标。
- **实时局面** 可选用 Live 0.3.1 源码版的本地导出器，跟随本席休整期。普通发行版下工作台使用已保存的回放。

## 原有模块

- 一个独立设计的 Windows 桌面工作台，三个上游模块的注册、手动配置和启动入口。
- Arknights Live JSONL、StrongholdAssistant MatchRecord JSON（单条或数组）、ArkDPS BattleRecord JSON 的历史摘要导入。
- 本地持久化、导入去重、来源标记、伤害/治疗/护盾摘要、每回合资金、手动关联多来源记录。
- 未知与零值分开；没有可靠完整累计采样不计算全程 DPS/HPS。
- 不包含上游二进制、游戏美术、模型权重或游戏静态数据；没有内置抓包、截图识别、注入、游戏自动操作或实时 HUD。
- 已用 Live V3_1_1 匿名单人、多人回放验证战术逻辑。Windows 实机、实际联机时延和其他上游导出仍待实测。

## 开发运行

建议 Windows 10/11 x64、Node.js 22 或更新版本。

```powershell
git clone https://github.com/wangjue18/wsyx.git
cd wsyx
npm install
npm test
npm run check
npm start
```

先分别从原项目的官方发布页获取并自行安装/解压所需工具：

- [Arknights Live](https://github.com/c-x-b/arknights-live/releases)
- [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant/releases)
- [ArkDPS](https://github.com/ChildeRolando/ArkDPS/releases)

在模块管理选定对应 exe 并按需启动。此阶段不会自动启动、提权或控制外部程序，也不会验证外部程序是否已连接游戏。战术页会执行你选择的 Live 目录中的引擎代码。其余未集成的上游功能仍在各自原窗口使用。同时运行重叠监听工具前，请确认各自的资源和权限要求。

在模块管理中导入对应历史文件（每文件最大 64 MiB），随后从历史与复盘中选择记录查看摘要或手动关联。历史摘要中的 Live 记录仅统计帧数与时长，战术页另行读取源文件。StrongholdAssistant 只接受 MatchRecord 结构。ArkDPS 支持 schema_version=1 的基础字段，复杂版本/结算还原尚待实测。导入源文件保持不变，工作台仅保存规范摘要（包括来自源文件的干员名称、阵容名等），不上传历史或认证数据。

## 开发文档

- [完整功能清单与阶段路线图](docs/ROADMAP.md)
- [模块架构、数据合同与扩展要求](docs/ARCHITECTURE.md)
- [上游项目与许可边界](docs/UPSTREAMS.md)

当前仓库为独立开发工作区；上游许可证和数据权属不得混同。没有对上游程序进行重新授权或重新分发。
