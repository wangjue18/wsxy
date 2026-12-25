# WSYX · 卫戍协议插件融合版

面向《明日方舟》玩家的非官方、模块化本地作战工作台。目标是统一卫戍协议实战情报、阵容规划、战斗统计和历史复盘，并可继续接入其他工具。项目与游戏权利方及上游作者无隶属关系。

## 当前阶段：0.1.0 开发基础

- 一个独立设计的 Windows 桌面工作台，三个上游模块的注册、手动配置和启动入口。
- Arknights Live JSONL、StrongholdAssistant MatchRecord JSON（单条或数组）、ArkDPS BattleRecord JSON 的历史摘要导入。
- 本地持久化、导入去重、来源标记、伤害/治疗/护盾摘要、每回合资金、手动关联多来源记录。
- 未知与零值分开；没有可靠完整累计采样不计算全程 DPS/HPS。
- 不包含上游二进制、游戏美术、模型权重或游戏静态数据；没有内置抓包、截图识别、注入、游戏自动操作或实时 HUD。
- 已验证核心单元测试和 JavaScript 语法，尚未在 Windows 实机或真实上游导出文件上端到端验证。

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

在模块管理选定对应 exe 并按需启动。此阶段不会自动启动、提权或控制外部程序，也不会验证外部程序是否已连接游戏。上游工具的全部功能仍在各自原窗口使用；不要误认为已经合并为原生统一界面。同时运行重叠监听工具前，请确认各自的资源和权限要求。

在模块管理中导入对应历史文件（每文件最大 64 MiB），随后从历史与复盘中选择记录查看摘要或手动关联。Live 仅统计记录帧，不解码原始协议；StrongholdAssistant 只接受 MatchRecord 结构，不支持任意备份容器；ArkDPS 支持 schema_version=1 的基础字段，复杂版本/结算还原尚待实测。导入源文件保持不变，工作台仅保存规范摘要（包括来自源文件的干员名称、阵容名等），不上传历史或认证数据。

## 开发文档

- [完整功能清单与阶段路线图](docs/ROADMAP.md)
- [模块架构、数据合同与扩展要求](docs/ARCHITECTURE.md)
- [上游项目与许可边界](docs/UPSTREAMS.md)

当前仓库为独立开发工作区；上游许可证和数据权属不得混同。没有对上游程序进行重新授权或重新分发。
