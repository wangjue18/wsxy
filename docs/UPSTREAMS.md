# 上游项目与边界

本分支改变了 Live 的交付方式：不再只做外部适配器，而是把 [Arknights Live](https://github.com/c-x-b/arknights-live) 的 GPL-3.0-or-later 源码固定到 `d0ad634639818660bf15aa88abaeb30b249950cb`（v0.3.1，main，2026-12-24）并纳入 [upstreams/arknights-live](../upstreams/arknights-live) 作为自有 fork。WSYX 从该 fork 源码构建引擎、模拟器、原生工具和完整 sidecar，随 WSYX 安装包一起分发；最终用户不需要另行下载或配置 Live。主进程只增加可选的 WSYX 只读导出钩子；打包配置额外纳入离线首领评测脚本、引擎/数据与 CommonJS 作用域文件。详见 [内置上游说明](EMBEDDED.md)。

StrongholdAssistant 与 ArkDPS 本阶段仍未内置、未复制或再分发其源码/二进制：前者仍需按需从上游发布页获取，后者仍只有用户自己导入 BattleRecord JSON 的历史摘要。StrongholdAssistant/ArkDPS 的适配器仍解释公开格式字段，工作台的战术引擎不再加载用户机器上任意外部 Live 目录。

| 项目 | 参考版本 | 技术栈 | 许可 | 本分支状态 |
|---|---|---|---|---|
| [Arknights Live](https://github.com/c-x-b/arknights-live) | v0.3.1 | TypeScript、Electron、Preact、C、Stronghold-Protocol | GPL-3.0-or-later（README/LICENSE） | 自有 fork 源码入库，编译产物随 WSYX 内置分发 |
| [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) | v1.5.0 | C#/.NET 8、WPF、WebView2、Svelte 5/TS | GPL-3.0-only（README；旧贡献另见 NOTICE） | 仍为外部可选模块，计划后续评估内置 |
| [ArkDPS](https://github.com/ChildeRolando/ArkDPS) | main（2026-12-17 push） | Python、.NET 10、桌面桥 | Tim23333 Non-Commercial Software License 1.0 | 仍为外部可选模块；再分发许可待确认 |

StrongholdAssistant 的 src/replay/vendor/arknights-live 已纳入 Live 状态解析，后续应尽量复用一个兼容的卫戍协议状态链路，不重复采集。其 v1.5.0 发布说明明确不随包发布 AlphaArk 原始权重；不可擅自引入。DPS 的统计能力及版本依赖不同于旁路状态链路，在许可与集成方案明确前保持外部工具独立。

- [Live LICENSE](https://github.com/c-x-b/arknights-live/blob/main/LICENSE) / [ASSETS](https://github.com/c-x-b/arknights-live/blob/main/ASSETS.md)
- [SA LICENSE](https://github.com/LBEILC/StrongholdAssistant/blob/main/LICENSE) / [NOTICE](https://github.com/LBEILC/StrongholdAssistant/blob/main/NOTICE)
- [ArkDPS LICENSE](https://github.com/ChildeRolando/ArkDPS/blob/main/LICENSE) / [THIRD_PARTY](https://github.com/ChildeRolando/ArkDPS/blob/main/THIRD_PARTY.md)

内置 fork 仍受 GPL-3.0-or-later 约束。对外分发含内置 Live 的 WSYX 二进制时，须随附 LICENSE/素材声明并按 GPL 履行对应源码提供义务；本分支在公开仓库保留可构建的对应源码、固定基线、修改位置和打包内的 `WSYX-FORK-NOTICE.txt`。GPL 的源码义务可能影响与内置 Live 结合作品的整体分发方式，需由仓库所有者确认 WSYX 自身许可并评估；若未来内置 StrongholdAssistant，其 GPL-3.0-only 条文也需一并核对。ArkDPS 的非商业限制独立于 GPL，未确认允许再分发前不得把其代码/二进制打进安装包。以上不是法律意见。当前仓库未设定整体发行许可证，也未重新分发 StrongholdAssistant、ArkDPS 或任何上游权重；公开发行前由仓库所有者确认自己的代码许可及第三方权利边界。
