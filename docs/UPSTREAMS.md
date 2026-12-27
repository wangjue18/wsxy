# 上游项目与边界

本分支改变了上游交付方式：不再只做外部适配器，而是把 [Arknights Live](https://github.com/c-x-b/arknights-live) 的 GPL-3.0-or-later 源码固定到 `d0ad634639818660bf15aa88abaeb30b249950cb`（v0.3.1，main，2026-12-24）并纳入 [upstreams/arknights-live](../upstreams/arknights-live) 作为自有 fork，增加只读局面导出钩子并移除其在线自动/手动更新功能，使内置 sidecar 只随 WSXY 发版更新；同时把 [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) 的 GPL-3.0-only v1.5.0 源码固定到 `7deea81f2eca54d3bf0c5391ed3ef67f1a48d981`（main，`Release v1.5.0`）并纳入 [upstreams/stronghold-assistant](../upstreams/stronghold-assistant) 作为自有 fork。WSXY 从 fork 源码构建 Live 引擎/模拟器/原生工具/完整 sidecar，并用 .NET 8 SDK 自包含发布 StrongholdAssistant，一起随 WSXY 安装包分发；最终用户不需要另行下载或配置这两个上游。具体修改、构建与范围见 [内置上游说明](EMBEDDED.md)。

ArkDPS 本阶段仍未内置、未复制或再分发其源码/二进制。打包版只提供已内置的 BattleRecord JSON 历史摘要导入，并在模块管理隐藏外部程序的选择/启动入口，因此最终用户无需下载任何上游 exe；开发态（非打包运行）仍保留可选的外部程序入口用于对照。它的 Tim23333 Non-Commercial Software License 1.0 是否允许随包再分发尚未确认，未确认前不得打包。工作台的战术引擎不再加载用户机器上任意外部 Live 目录。

| 项目 | 参考版本 | 技术栈 | 许可 | 本分支状态 |
|---|---|---|---|---|
| [Arknights Live](https://github.com/c-x-b/arknights-live) | v0.3.1 | TypeScript、Electron、Preact、C、Stronghold-Protocol | GPL-3.0-or-later（README/LICENSE） | 自有 fork 源码入库，编译产物随 WSXY 内置分发 |
| [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) | v1.5.0 | C#/.NET 8、WPF、WebView2、Svelte 5/TS | GPL-3.0-only（README；旧贡献另见 NOTICE） | 自有 fork 构建源码入库，.NET 自包含程序随 WSXY 内置分发 |
| [ArkDPS](https://github.com/ChildeRolando/ArkDPS) | main（2026-12-17 push） | Python、.NET 10、桌面桥 | Tim23333 Non-Commercial Software License 1.0 | 程序本体未内置；打包版只保留已内置历史导入，开发态保留可选外部入口；再分发许可待确认 |

StrongholdAssistant 的 src/replay/vendor/arknights-live 已纳入 Live 状态解析，后续应尽量复用一个兼容的卫戍协议状态链路，不重复采集。其 v1.5.0 发布说明明确不随包发布 AlphaArk 原始权重；本次只纳入其公开仓库跟踪的构建与运行文件，不擅自引入额外模型或权重。DPS 的统计能力及版本依赖不同于旁路状态链路，在许可与集成方案明确前保持外部工具独立。

- [Live LICENSE](https://github.com/c-x-b/arknights-live/blob/main/LICENSE) / [ASSETS](https://github.com/c-x-b/arknights-live/blob/main/ASSETS.md)
- [SA LICENSE](https://github.com/LBEILC/StrongholdAssistant/blob/main/LICENSE) / [NOTICE](https://github.com/LBEILC/StrongholdAssistant/blob/main/NOTICE)
- [ArkDPS LICENSE](https://github.com/ChildeRolando/ArkDPS/blob/main/LICENSE) / [THIRD_PARTY](https://github.com/ChildeRolando/ArkDPS/blob/main/THIRD_PARTY.md)

许可与分发：内置 Live fork 仍为 GPL-3.0-or-later；内置 StrongholdAssistant 为 GPL-3.0-only，分发包内保留其 LICENSE、NOTICE、ASSETS 与 `app/licenses` 第三方声明、源码说明。对外分发含这些内置组件的 WSXY 二进制时，须履行对应 GPL 的许可证、源码提供与声明义务；组合分发可能影响 WSXY 整体的许可安排，需由仓库所有者确认并评估，必要时寻求专业意见。ArkDPS 的非商业限制独立于 GPL，未确认允许再分发前不得把其代码/二进制打进安装包。以上不是法律意见。当前仓库未设定整体发行许可证，也未内置 ArkDPS 或任何未授权上游权重；公开发行前由仓库所有者确认自己的代码许可及第三方权利边界。
