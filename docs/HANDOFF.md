## feat/wsyx-tactics-overlay · 三目标摆位搜索

本次沿用 `9a68f50` 的内置上游和整回合结算。参考 StrongholdAssistant v1.5.0 的战术评分和模拟退火思路，在 WSYX 的 JS 工作进程中独立实现。没有新增模型、外部进程或依赖。实现入口为 `src/tactics/runtime.js` 的 `analyze`，搜索参数与回放样例见 [战术说明](TACTICS.md)。

Linux、Node 24 下用内置 Live 的两份 V3_1_1 回放，比较多人 R5、R8、R12 和单人 R3、R9、R11。新旧快速档均为 12 套 × 2 次，独立复测各 6 次。多人 R8 的保血复测平均漏怪由 5 降至 4，调整人数由 1 增至 8，叠层复测平均漏怪由 6 增至 8.33。其余五轮保血复测平均漏怪持平。样本仅用于回归，不能推出所有局面都会提升。

`npm run check`、内置 Live UI 类型检查和构建通过，设置 `WSYX_TEST_LIVE=upstreams/arknights-live` 后 85 项测试全部通过。已检查单人和多人各 13 个普通回合的路径和快速评分。样例没有飞行路线，对空覆盖使用合成测试。工作进程与 jsdom 已验证 R8 预演 R9、复测、协防揭晓和 R14 首领事后推演。Windows 实机、打包和实际操作耗时仍待验证。

## main 历史进度 · v0.3.0

Windows x64 免安装包由 tools/package_windows.py 构建，首次启动步骤见 QUICKSTART.txt。发布时应同时上传 ZIP 与 SHA-256 校验文件。下方旧交接中的未发布说明是历史状态。

战术备战规则集中在 src/tactics/counters.js。当前或后续遇到鳍时不推荐卫护系统，检查盾与力场会随获取自动合成（分给不同干员也无法规避）、诱导和同名干员的装备冲突。本次备战更新两阶段分别通过 52、59 项测试。已按两个支持版本核对名称，使用多人回放和合成的胄→鳍场景检查界面。尚缺实战含鳍的独立回放和 Windows 验证。

已完成部分必含与双人组合、最坏漏怪筛选与双限制复测、阶段目标概率和 ArkDPS 逐记录排序。详见 [战术说明](TACTICS.md) 和 [后续进度](ROADMAP.md)。下方为原始交接快照。下一步优先补充独立道具样本和 Windows 验证。
新增三目标搜索、整局备战和未来波次、历史协防情景与首领事后联算。Node 24、Live d0ad634 下各阶段通过 46、48、50 项测试，含单人及多人集成测试。另用 jsdom 与实际工作进程检查多人 R8 预演 R9、复测、协防揭晓和切换 R14 联算。未验证 Windows 游戏实机与视觉布局。
首领联算仅限回放与可用的源码版脚本。下一步优先核对战前分组和血池依据、协防逐怪残血与队友局面。


# WSYX 开发交接 · 2026-12-25

暂停位置是 wangjue18/wsyx 的 main 分支，版本号 0.3.0。此次保留源码开发快照，没有打标签或发布安装包。用户要求先梳理架构，再分阶段开发随机结果预测和双目标摆位推荐，每个阶段直接提交并说明进度。当前按用户要求暂停，交由 Codex 接手。

## 已提交的阶段

| 阶段 | 变更与入口 |
|---|---|
| 基线 058e997 | Electron 桌面应用、三个来源的历史导入与手动关联、Live 回放与可选源码桥、十类规则和战斗搜索。 |
| 第一阶段 85fad24 | src/core/lineup.js 和 src/plugins/stronghold.js 负责阶段阵容及缺口。通过 Live 内容标识查找手动关联组，展示单独的 ArkDPS 实战记录。旧摘要重导可补充计划。 |
| 第二阶段 0f6fa4b | src/tactics/prediction.js 支持按目标反查道具及携带者、重复格和多选估算、回放分项核对。候选覆盖与唯一预测命中分开。 |
| 本次交接提交 | src/tactics/placement.js 的 rankLayouts 按指定盟约与平均漏怪上限重新排序。verifyLayouts 用六个独立固定种子复测，单独展示原位和两个建议的结果。 |

## 接手入口

- 先读 [架构](ARCHITECTURE.md)、[战术说明](TACTICS.md)、[路线图](ROADMAP.md) 和 [上游边界](UPSTREAMS.md)。
- src/desktop/main.js 和 session.js 管理原生选择器与子进程。src/tactics/worker.js 维护局面版本、取消、搜索、复测及揭晓。src/desktop/tactics.js 渲染界面。切换局面必须使旧任务失效。
- src/tactics/snapshot.cjs、feed.js、replay.js 生成或读取本席休整期输入。runtime.js 调用本机 Live 的回放和战斗模块。forecast.js 只能读操作前上下文。手动关联的历史统计、事后观察、等权示例都不能作为预测输入。
- 使用 Node.js 22 或更新版本。浏览历史和普通单元测试无需本机 Live。Windows 完整使用步骤见 [战术说明](TACTICS.md)。上游引擎、样例、游戏数据、依赖目录和临时测试工具不在本仓库中。

## 复现验证

在仓库根目录执行以下命令。普通测试默认跳过上游回放集成项。

```powershell
npm install
npm run check
npm test
```

另行准备编译过的 Arknights Live v0.3.1 源码目录，包含 dist/engine、data、scripts、vendor/stronghold-sim 以及 scripts/fixtures/records 原始匿名样例。验证采用 Live 源码 d0ad634639818660bf15aa88abaeb30b249950cb、V3_1_1 单人和多人样例。用户本地可以这样启用集成测试。

```powershell
$env:WSYX_TEST_LIVE = (Resolve-Path ..\arknights-live).Path
npm test
```

暂停前最终验证使用 Node.js 24 和上述 Live 引擎，40 项测试全部通过，含单人和多人回放集成测试。npm run check 语法检查通过。

界面使用 Linux 下的无头 Chromium 和实际工作进程输出检查了阶段切换、历史对照、目标反查、揭晓、整局核对、重新排名、独立复测展示和窄屏布局。StrongholdAssistant 和 ArkDPS 数据使用按上游结构构造的样例。没有在 Windows 实机启动游戏验证。

## 数据和待办

1. 两份匿名回放共 42 个可核对事件。规则唯一 2/2，有条件唯一 1/1，其余候选覆盖 38/39。单人第 13 回合人事部记录出现重复和普通补位，目前计为未覆盖。请先补充独立样本确认刷新机制，保持事前与事后隔离。
2. 缺少信标、紧急调度券及部分强化效果的直接回放样本。未公开的随机值仍无法唯一确定。不要将模拟抽取次数当作预测准确率。
3. 多人第 8 回合快速档共 12 套，每套 2 次。原位、保血、叠层平均漏怪分别为 9、3、6.5，新增层数为 59、58、61。另用 6 个种子复测后，平均漏怪分别为 8、5、6，新增层数约为 59.33、58、60.33。复测条件固定，不重复计入搜索。仅支持本席普通回合有限搜索。
4. 下一轮优先核对真实 StrongholdAssistant 和 ArkDPS 导出、Windows 下 Live 目录和桥接、快速换局取消及推演耗时。首领和跨席协防仍未实现。未验证同一局、同一席位、同一回合前不要自动合并统计。
