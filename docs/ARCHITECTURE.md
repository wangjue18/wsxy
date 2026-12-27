## 有效词条编辑状态

词条使用固定网格与恒定字重，组件内以 revision 生命周期保存首次选项顺序。操作与提示行独立，防止换行挤动选项。详情弹窗高度固定、预留滚动条空间，加载与完成使用同一容器。推荐使用三列固定标签；overlay-live 保留三目标并以 sameAs 表示同摆位关系，展示层不再对目标入口去重，底层候选去重与评分不变。

WsyxTacticsWidget 与 WsyxTacticsDetail 在结果分支外共用 BondControls/EffectiveBonds。草稿按 revision 隔离，以提交前的服务端选择为基准；逐项点击只修改草稿，“按所选重算”显式调用重算接口。服务端确认已提交目标时保留确认期间产生的新修改。PlanView 继续使用结果自己的 targetBonds 计算显示分数。

overlay-live 在顶层保存同 revision 的 bondChoices 并合并新样本选项，progress 清理旧结果时保留选项；view 切换局面重置选项。QuickModalLayer 透传 bonds 参数到 wsyxTacticsRun，空数组明确表示全部。

## 实时触发与情报更新

live-input.js 分离 liveInputKey 与 liveInfoKey。前者只比较自动摆阵依赖，归一化实体集合顺序，保留指令和波次动作顺序，并按产品要求排除经济字段；后者比较完整情报。worker 对战斗变化等待 900ms 稳定窗口，同步使用 revision 与输入指纹防止过期任务启动。手动执行立即取消等待并开始，取消、应用和断开也清理定时器。

同一战斗输入下通过 intel 事件刷新情报，保持 revision 与搜索结果。latestSnapshot 保留当前 board/bench 的 UID 顺序并读取最新经济数据；发生实际换人时使用最新实体集合。搜索与独立复验持有原始模拟输入。原生工作台仅刷新情报区域，Live reducer 保留 result、progress 和 appliedPlan。

## 左上按钮安全区统一悬浮窗

OverlayApp 使用单一 UnifiedLivePanel 容纳战术卡、敌情和嵌入式 FullscreenTopBar，删除右侧独立敌情和顶隙独立工具栏的渲染入口。默认恢复按钮安全区：主面板在左上（`left: 0.9%`、`top: 1.4%`、展开宽 `22.5%`），赛前 Ban 窗在左下，Boss 预测/伤害卡在左侧；右上角留给游戏原生的跳过选择、确认准备等按钮，也仍可手动把悬浮窗拖到右上。共用 sim 的位置与缩放，内容滚动，按当前视口和锚点限制可用高度与边界。手动拖拽后的坐标以左侧绝对位置保存并优先于默认锚点，重置布局恢复安全默认。收起使用 hidden 保留子组件，避免丢失已应用参考方案。棋盘校准时保留工具区并提高容器层级，属性卡仍独立定位。

src/shared/overlay-panel.ts 定义显示功能清单与白名单归一化。主进程 overlay-prefs 与 UI phase-layout 共用规则，panelSections 的部分更新合并已有开关，panelCollapsed 单独持久化。Live Settings 通过原有偏好 IPC 即时同步；resetLayout 恢复展开和默认功能。显示开关与全局“启用战前推演”分开，沿用原后台推演与应用生命周期。

嵌入窄面板的决策卡不再沿用底部宽横幅尺寸：单波/双波卡都收缩到容器宽度；悬赏双波参考上下堆叠，每条敌人独占一行，标题和长名称允许换行，避免 R4 列或右侧敌名被横向裁掉。

## 分阶段推演与参考方案状态

placement.recommend 保留全量评估路径供测试与对照。runtime.analyze 在标准档默认启用 staged，其他档位维持原策略。初筛使用共同的 1 至 4 号种子，staged.js 按三目标排名和均值波动选择精评名单，精评只请求 5 至 12 号种子。samples 缓存以候选对象保存初筛结果，最终 scores 仅包含等样本数的精评结果。原位始终保留。verifyLayouts 继续使用独立的 1001 至 1020 号种子，禁止对尚未精评的结果执行正式复测。

worker 通过 partial 事件发布暂定结果，progress 不清除同次任务已发布的暂定结果。Live 的 result 契约记录 provisional、pilotSeeds、finalists、simulations，状态栏说明初筛与精评进度。模拟中间结果不跨 revision 复用。

apply/release 是只读参考方案控制，未连接游戏操作接口。应用请求仅接受当前 revision 和已有候选，所有入口都携带完整摆位签名。Native IPC 通过 requestId 等待 worker 确认实际选中候选，过期请求明确拒绝，前端在确认前保留临时参考图，失败时撤销。worker 以数据会话、回合、席位、地图和版本约束固定状态，忽略同回合阵容变化触发的搜索。参考图放宽棋盘签名校验仅限本席已应用状态，仍检查回合及席位。释放后重新读取最新 feed。新局面或阶段退出时清除固定状态。

isSelf:false 的快照在 runtime 中直接执行一次当前阵容的多样本评估，返回 simulationOnly，不生成候选。overlay 序列化时移除全部方案列表，界面只展示原阵容模拟值。

离线校准由 validation.js 提取观察、validation-report.js 生成报告、tools/validate-recordings.mjs 调度模拟。观察值不进入战前 snapshot。runtime 的 onSamples 仅向本地开发工具提供独立副本，evaluateLayoutSamples 仅用于对已生成候选补样本与独立核对，两者均不对 worker/preload 开放。tools/validate-staged.mjs 固定候选池检查筛选误差，不改变正式推荐或复测种子。

# 当前默认架构 · Live 单应用

Live 主进程加载随包 vendor/wsyx/src/desktop/live-host.js，直接管理 Session 和本地战术 worker。独立工作台的主进程不再参与正常启动，也不再拉起 WSYX.exe。新增工作台是 Live 所有的可选窗口，使用隔离 preload 与 live-workbench 前缀 IPC，校验发送窗口及主 frame。

src 下的 core、plugins、tactics、desktop 是共享模块的规范源。Live 构建 UI 时执行 scripts/sync-workbench.cjs，复制到忽略版本控制的 vendor/wsyx，并写入 ESM package.json。electron-builder 将它放到 resources/vendor/wsyx，更新清单将此目录归入 core。tools/build-live.mjs 与 package_windows.py 校验关键资源。源目录没有复制旧 desktop/main.js。

Live 默认开启自己的固定导出模块，工作进程仍通过只读局面和小型状态文件解耦。它们均由同一个应用拥有。退出 Live 关闭 Session，关闭工作台窗口保留实时跟随。窗口首次打开或重载时按顺序恢复缓存事件，渲染层完成状态初始化后才允许接收事件。原始录像与网络抓包不写入工作台摘要。

Live 自己的用户目录下 workbench/state.json 保存摘要和关联。首次运行时仅在新文件不存在的情况下读取并验证旧默认 WSYX 目录的 state.json，再复制一份，保留原文件。所有导入继续使用原生文件选择器，64 MiB 上限及插件扩展名校验。导入页不再提供外部应用启动。

以下保留迁移前设计与原模块契约作为背景。

# 模块架构

## 目标结构

```text
用户界面 / 独立统一 HUD / 复盘工作台
                  │
           应用核心与事件路由
        ┌─────────┼──────────┐
    对局状态     规划推演     战斗统计
        │         │          │
     卫戍适配器  模拟适配器  DPS 适配器
        │                    │
  有权使用的上游独立程序/明确本地接口/用户导入
```

第一阶段实际结构：Electron 主进程负责原生文件选择、模块启动、持久化；隔离的 preload 仅暴露固定业务动作；renderer 不具备 Node 或网络访问权限。core/registry 维护静态可信插件和导入入口，core/store 串行、原子替换本机 JSON 状态；plugins/ 中每个源单独实现解析器。未来改用 SQLite 和独立长运行 worker 时保持相同业务接口。

内置上游分支新增 `tactics/embedded.js`：打包态只解析随包分发的 `resources/upstreams/arknights-live` 与 `resources/upstreams/stronghold-assistant`，忽略环境变量和用户旧路径；开发态优先仓库内两个 fork 的构建产物（Live `release/win-unpacked`、StrongholdAssistant `out/embed-publish`），`WSYX_LIVE_ROOT` 仅作 Live 开发对照覆盖。Arknights Live 与 StrongholdAssistant 已从外部可选插件升级为带自有源码 fork 的内置 sidecar（前者完整 Electron 程序+战术引擎，后者 .NET 自包含程序）；ArkDPS 的程序本体未内置，打包态界面只保留已内置的历史摘要导入并隐藏外部程序入口，开发态仍沿用下面的外部登记契约。

## 当前插件契约

- 每个可信模块在 src/plugins/ 下实现独立对象；index.js 显式注册。Arknights Live 的引擎与完整程序随包内置，其余外部模块沿用显式登记。
- 必须有唯一 id、name、source、license、版本、支持的外部入口/扩展名、capabilities 描述及 parse(text, filename) 方法，返回 schema=1 的摘要数组。
- 文件内容不执行、不据此加载代码。未知插件、重复 id 直接失败；用户须显式选择外部 exe、显式启动，未验签的第三方程序由用户自行核验；本应用不下载或自动启动。capabilities 表示上游范围，不代表统一工作台已经实现。
- 数据摘要 id 按源与内容哈希；保存来源、观察/导入时间、时长（秒）、结果、覆盖范围、指标及行。Live 原始帧的毫秒跨度换算为秒，记录结束标记不代表已验证完整；DPS 从全程累计样本推导全程平均速率而非上游瞬时/接敌 DPS；缺失用 null。
- 待加入新模块时，优先提供独立 adapter、合成/真实脱敏样例和验证测试；当前 exe 登记与文件导入界面可复用。

## 战术模块 · 0.2.0

- desktop/session.js 仅接受原生文件选择器确认的回放与主进程解析出的可信 Live 运行目录。打包态该目录固定为包内内置 fork；开发态可用仓库内构建产物或临时覆盖。预加载层只公开固定命令和事件。任何局面中的字符串都不能用来指定引擎代码路径。子进程用于隔离界面阻塞和崩溃，拥有当前用户权限，因此引擎目录必须可信。
- tactics/snapshot.cjs 把 Live 的本席休整期转换成 wsyx.tactics/1。replay.js 保存每回合最后一个本席休整节点，另为可识别的使用与三连创建事前节点。事后变化单独保留在工作进程，只有 reveal 命令返回。普通历史摘要不受影响。
- exporter.cjs 用 wsyx.feed/1 写入时间戳、会话起点和当前局面。内置 Live fork 在主进程状态更新处有可选钩子：仅当 WSYX 启动内置程序并设置 `WSYX_EXPORT=1`、`WSYX_EXPORT_MODULE` 时调用。feed.js 校验包大小、版本、本席、阶段、数组上限与时效。worker.js 在切换局面时递增 revision 并取消旧任务，防止旧结果覆盖新状态。
- runtime.js 从 Live 读取版本数据并构建候选池和推演输入。forecast.js 仅接收使用前的简化上下文，扩展道具时注册名称、规则、状态和测试。placement.js 独立于具体引擎，以 evaluate 回调获取候选摆位的逐次漏怪与盟约增量。替换引擎需保证相同计数口径、朝向和坐标含义。
- live-routes.js 从同一份战前 BattleSpec 读取实际选中的出怪动作，复用 Live 的 Grid、路线归一化与朝向函数。tactical-score.js 按当前局面缓存各干员在各格和朝向的覆盖范围，计算战斗与叠层的启发式分值。仅在本次任务内使用这些缓存。
- anneal.js 从原位分别搜索三个方向，使用独立于战斗的固定伪随机序列，按迭代次数降温并定期让出事件循环。placement.js 将入选方案和局部搜索方案按 UID、坐标和朝向去重。所有进入排名的摆位都经过相同批次的 Live 推演和 round-layers.js 整回合结算。复测仅使用已选出的摆位，工作台和悬浮窗只收取搜索数量摘要与推演结果。
- substitutions.js 用束搜索为每个换人组合生成合法摆位，按三个目标选择不同阵容。每次更换阵容时按新成员顺序重建战术评分器。候选数组下标对应原上场干员，调位只改变坐标和朝向。新 UID 上的 fromSlot 是原备战格的零基编号。
- roster.js 按 UID 从当前快照重建场上和备战席。换人时复用 round-layers.js 的自选与转职数据视图，并调用 Live 的 computeBonds。搜索和独立复测共用 battleEvaluator，原阵容保留快照盟约。工作进程仅接收布尔开关 allowBench，干员和格位来自快照。悬浮窗按推荐上场者的 UID 和原备战格校验结果是否仍可使用。
- 其他插件尚未共享战术快照。下方统一事件模型仍属规划。

## 跨模块事件合同（规划）

使用版本化事件 envelope：
```json
{
  "schema": 1,
  "source": "adapter-id",
  "sourceVersion": "...",
  "gameVersion": "...",
  "matchId": "...",
  "round": 1,
  "subBattleId": null,
  "player": null,
  "sequence": 1,
  "observedAt": "2026-12-25T00:00:00Z",
  "kind": "match.snapshot",
  "coverage": "unknown",
  "payload": {}
}
```
事件类型包括 match.started/ended/reset、match.snapshot、board.updated、shop.updated、economy.updated、enemy.updated、covenant.updated、metrics.updated、simulation.completed、source.health。每个来源独立 sequence，断线重置、时间校验、版本协商、过期清退。真实游戏时间和本地观察时间必须分开；不使用同名干员或日期作为自动关联唯一键。只有可靠跨来源身份对应和统计口径验证才允许自动合并，否则保留手动关联与独立数值。

## 运行与安全原则

- 不需要云服务才能查看本地历史；无自动联网、上传、游戏操作或提权。
- 对局原始网络数据不持久化到工作台；只保留必要摘要。导入源文件不上载也不修改，外部程序自己的隐私行为由其独立决定。
- 后续外部桥采用独立进程、用户授权、可撤销本地权限、受限 IPC、明确版本与心跳、访问白名单；不动态载入任意网络脚本。
- 真实值、观测不完整、模拟预测分别显示。模式、局、玩家、阶段、角色实例、伤害口径均需匹配才可比较。
- 待验证真实格式的差异、异常退出、文件过大、权限、版本不匹配、重复导入、Windows 打包与 UAC、窗口焦点和覆盖层冲突。

## 三个来源如何进入同一战术页

0.2.0 的工作台已能从 Live 还原战前阵容、商店、波次并在子进程运行战斗。此前 StrongholdAssistant 只留下阵容名和每回合资金，ArkDPS 累计行只在历史页显示。当前将三者分为战前输入、玩家目标与历史对照，避免用战斗结束后才知道的数据计算事前建议。

| 来源 | 适配器输出 | 战术页用途 |
|---|---|---|
| Live 0.3.1 | 本席局面、实体、波次、回放内容标识 | 战前输入，也是关联历史的依据 |
| StrongholdAssistant 1.5.0 | MatchRecord.local.lineup 的阶段、固定及任选成员、精锐、装备、盟约和升本目标 | 用当前回合和持有情况计算缺口，标记商店和道具候选 |
| ArkDPS | BattleRecord 逐行累计与采样范围 | 仅显示手动关联的整场统计，不自动匹配同名干员，不参与排名 |

core/lineup.js 在导入时校验阶段范围和组选约束，去除笔记及远端标识。无有效计划时还能浏览历史摘要。阵容阶段含首尾回合，未命中阶段时用成型阵容。任选组按不同名字计数，凑足后停止追踪未持有成员。保留强化意图并单独提示精锐缺口。

所有计划均可手选。仅当打开与历史导入内容完全一致的 Live 回放，而且手动关联组内有且只有一个有效计划时才预选。多条 DPS 保持各自的统计口径，未关联和实时模式不自动引入实战历史。重导同一 StrongholdAssistant 源文件时只为旧摘要补齐缺失的计划，保留原记录 ID、时间和对局关联。不同内容视为新记录。

## 波次和复盘

snapshot.cjs 只导出当时可见的计划、装备名称和本席历史协防计数。waves.js 负责备战规则和未来波次输入，UI 只能指定目标回合。review.js 把历史情景计算和事后结算分开。worker.js 在独立复测中沿用原搜索的波次，换局面取消任务。boss.js 仅使用可信 Live 根目录下固定的本地评测脚本，对主进程指定、内容标识一致的单局回放做事后联算，输出按回合和版本筛选。所有复盘数据均不进入 forecast.js。

备战规则由 tactics/counters.js 维护，按首领名、普通波次类型和具体敌人分层。waves.js 仅用当时的战前快照和 makeContext 的名单、等级生成建议，按适用回合合并，跨波次检查诱导冲突。只有具体敌人出现才加载相应说明。新增规则时核对两个受支持版本的名称与预设技能，补充合成测试或上游回放测试。名称存在不代表实战效果已验证。

## 敌人属性服务

内置 Live 的 scripts/enemy-intel.cjs 通过 overlay:enemy-intel 按敌人 ID 与目标回合提供属性。主进程读取当前 Live 或回放引擎，服务按版本与模式缓存数据，复用 sim-spec-builder 的词缀倍率解析。原始数据表与仿真模块留在主进程，按需请求避免增大高频帧数据。打包清单包含独立属性脚本。

ui/shared/enemy-intel.ts 定义属性与悬停目标，EnemyDetails 在波次卡外独立定位。EnemyWidget 与后续波次列表复用目标数据，OverlayApp 同时处理 DOM 光标和穿透模式光标坐标。当波路线权限单独保留，未来波次及首领预览不会触发当波路线。切换目标取消旧异步结果，避免属性串到其他敌人。
