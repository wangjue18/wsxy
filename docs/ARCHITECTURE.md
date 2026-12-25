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

## 当前插件契约

- 每个可信模块在 src/plugins/ 下实现独立对象；index.js 显式注册。
- 必须有唯一 id、name、source、license、版本、支持的外部入口/扩展名、capabilities 描述及 parse(text, filename) 方法，返回 schema=1 的摘要数组。
- 文件内容不执行、不据此加载代码。未知插件、重复 id 直接失败；用户须显式选择外部 exe、显式启动，未验签的第三方程序由用户自行核验；本应用不下载或自动启动。capabilities 表示上游范围，不代表统一工作台已经实现。
- 数据摘要 id 按源与内容哈希；保存来源、观察/导入时间、时长（秒）、结果、覆盖范围、指标及行。Live 原始帧的毫秒跨度换算为秒，记录结束标记不代表已验证完整；DPS 从全程累计样本推导全程平均速率而非上游瞬时/接敌 DPS；缺失用 null。
- 待加入新模块时，优先提供独立 adapter、合成/真实脱敏样例和验证测试；当前 exe 登记与文件导入界面可复用。

## 战术模块 · 0.2.0

- desktop/session.js 仅接受原生文件选择器确认的回放与预先配置的 Live 运行目录。预加载层只公开固定命令和事件。任何局面中的字符串都不能用来指定引擎代码路径。子进程用于隔离界面阻塞和崩溃，拥有当前用户权限，因此引擎目录必须可信。
- tactics/snapshot.cjs 把 Live 的本席休整期转换成 wsyx.tactics/1。replay.js 保存每回合最后一个本席休整节点，另为可识别的使用与三连创建事前节点。事后变化单独保留在工作进程，只有 reveal 命令返回。普通历史摘要不受影响。
- 可选 exporter.cjs 用 wsyx.feed/1 写入时间戳、会话起点和当前局面。feed.js 校验包大小、版本、本席、阶段、数组上限与时效。worker.js 在切换局面时递增 revision 并取消旧任务，防止旧结果覆盖新状态。
- runtime.js 从 Live 读取版本数据并构建候选池和推演输入。forecast.js 仅接收使用前的简化上下文，扩展道具时注册名称、规则、状态和测试。placement.js 独立于具体引擎，以 evaluate 回调获取候选摆位的逐次漏怪与盟约增量。替换引擎需保证相同计数口径、朝向和坐标含义。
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
