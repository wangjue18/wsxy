# 上游项目与边界

本次依据 2026-12-25 可见的各项目 README、LICENSE、发布说明及类型定义整理；不复制上游源代码、二进制、图像、人物素材、静态游戏表或权重。历史适配器解释公开的历史格式字段。战术页通过独立进程加载用户本机可信的 Live 回放模块、sim-spec-builder 和随附的 stronghold-sim，未将这些组件打入本仓库。实时模式需另行在用户自己的 Live 开发目录启用导出调用。

| 项目 | 参考版本 | 技术栈 | 许可 |
|---|---|---|---|
| [Arknights Live](https://github.com/c-x-b/arknights-live) | v0.3.1 | TypeScript、Electron、Preact、C、Stronghold-Protocol | GPL-3.0-or-later（README） |
| [StrongholdAssistant](https://github.com/LBEILC/StrongholdAssistant) | v1.5.0 | C#/.NET 8、WPF、WebView2、Svelte 5/TS | GPL-3.0-only（README；旧贡献另见 NOTICE） |
| [ArkDPS](https://github.com/ChildeRolando/ArkDPS) | main（2026-12-17 push） | Python、.NET 10、桌面桥 | Tim23333 Non-Commercial Software License 1.0 |

StrongholdAssistant 的 src/replay/vendor/arknights-live 已纳入 Live 状态解析，后续应尽量复用一个兼容的卫戍协议状态链路，不重复采集。其 v1.5.0 发布说明明确不随包发布 AlphaArk 原始权重；不可擅自引入。DPS 的统计能力及版本依赖不同于旁路状态链路；现阶段保持外部工具独立。

- [Live LICENSE](https://github.com/c-x-b/arknights-live/blob/main/LICENSE) / [ASSETS](https://github.com/c-x-b/arknights-live/blob/main/ASSETS.md)
- [SA LICENSE](https://github.com/LBEILC/StrongholdAssistant/blob/main/LICENSE) / [NOTICE](https://github.com/LBEILC/StrongholdAssistant/blob/main/NOTICE)
- [ArkDPS LICENSE](https://github.com/ChildeRolando/ArkDPS/blob/main/LICENSE) / [THIRD_PARTY](https://github.com/ChildeRolando/ArkDPS/blob/main/THIRD_PARTY.md)

许可证有不同的分发要求，特别是 ArkDPS 的非商业限制与 GPL 的再分发要求。不能假设简单合并源码后能按一份许可证分发；独立进程也不自动保证许可证兼容，发布前必须结合实际组件关系、依赖、素材和发行方式检查许可及所需授权。当前仓库未设定整体发行许可证，未重新分发任何上游代码。计划遵循非商业同人工具方向，公开发行前由仓库所有者确认自己的代码许可及第三方权利边界。
