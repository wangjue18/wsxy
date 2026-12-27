# GPL / LGPL 对应源码提供说明

本文件说明 Windows 发行包 `Live-v0.3.1-integrated-win-x64-r12.zip`（下称「二进制包」）中
GPL / LGPL 组件的对应源码如何随包提供。修改发行内容或升级上游后，请同步更新本文件、
源码包内的 `SOURCE-MANIFEST.json` 与随附源码包。

## 二进制包内需要提供源码的组件

| 组件 | 许可证 | 上游与固定版本 | 本地源码位置 | 备注 |
| --- | --- | --- | --- | --- |
| **Arknights Live fork** | GPL-3.0-or-later | https://github.com/c-x-b/arknights-live ，基线 `d0ad634639818660bf15aa88abaeb30b249950cb`（v0.3.1） | `upstreams/arknights-live/`（含 `LICENSE`、修改后的 `src/`、`scripts/`、`native/`、`vendor/stronghold-sim/`） | 本项目为修改版：移除在线更新、内置只读导出桥、WinDivert/原生抓包、工作台等；源码中保留了修改历史 |
| **stronghold-sim 无头战斗模拟引擎** | GPL-3.0-or-later | https://github.com/sganggs/Stronghold-Protocol ，v0.4.2，commit `fde0305e74d372a5250370fec6c9659e5952b326`（2026-12-20） | `upstreams/arknights-live/vendor/stronghold-sim/`（含 `LICENSE`、`UPSTREAM.json`） | 上游的纯 JS ESM 精简子集（只含 Worker 依赖闭包与三期数据）。本地补丁见 `UPSTREAM.json` 的 `localPatches` 及 git 历史（叠层只读统计、上限计算、目标选择、赫德雷 S3 等修改） |
| **WinDivert 2.2.2**（`WinDivert.dll`、`WinDivert64.sys`） | LGPL-3.0-or-later 或 GPL-2.0-or-later（双许可） | https://github.com/basil00/WinDivert ，tag `v2.2.2`（commit `1789526ecfb9ff5397c94f9f54c1a3dc2fb60440`） | `third_party/WinDivert-v2.2.2-source.zip`（官方源码包，未修改） | 二进制取自官方 2.2.2-A 包，原样携带；许可证文本同时位于二进制包 `resources/licenses/WinDivert-LICENSE.txt`。运行时可通过替换同 DLL 的方式使用修改版 |

`wsxy` 自身的工作台 / 战术 / 源码位于 `src/`、`tools/`、`docs/`；相应构建脚本一并提供。
**StrongholdAssistant 程序本体不在 r12 二进制包内**，不随 r12 分发，也不需要为 r12 提供它的二进制源码。
（仓库内可能仍保留旧 `upstreams/stronghold-assistant/` 目录供历史参考；它不进入本源码包。）

### 不需要源码提供义务的组件

Electron / Chromium 及其第三方库使用 MIT / BSD 等宽松许可，二进制包已带
`LICENSE.electron.txt` 与 `LICENSES.chromium.html` 等声明，不要求提供源代码。
其余 npm / Python 构建依赖不在二进制包内再分发，源码包中 `package-lock.json` 已固定版本。

## 发行时实际怎么做

当前设置（2026-12-28 起）：**GitHub 仓库已公开**：https://github.com/wangjue18/wsxy 。
默认分支 `main` 已快进到包含 r12 对应源码的提交；源码包内 `SOURCE-MANIFEST.json` 记录了
源码提交与二进制构建提交。即使仓库已公开，仍推荐把二进制 zip 和对应源码 zip 放在一起交付给
同一个接收者，不收额外费用；这样接收者不必额外跳转仓库，也能确认对应关系。

- 二进制包：`dist/Live-v0.3.1-integrated-win-x64-r12.zip`
- 对应源码包：`dist/wsxy-source-<short-commit>.zip`（本次为 r12 对应的内容，元数据见源码包内 `SOURCE-MANIFEST.json`）
- 两者各自的 `.sha256` 文件也一并提供。

二进制包内的 `INTEGRATED-SOURCE-NOTICE.txt` 已指向公开仓库与对应源码提交。

**r12 本次实际分发（2026-12-28）：** 按发布者要求，百度网盘分享只上传了二进制 zip：

- 分享链接（永久有效）：https://pan.baidu.com/s/1BHsJdoXJNI51-Vppw82PSw?pwd=xcr6
  提取码：`xcr6`
- 文件：`Live-v0.3.1-integrated-win-x64-r12.zip`（SHA-256 `e90de750710c5044b071d3b11ccca36d377cb4d26f09952c017d23ea05081480`）
- 对应源码：公开仓库 https://github.com/wangjue18/wsxy 的 `main` 分支
  （r12 源码提交 `af6c136`；`af6c136` 之后的文档提交不改变可执行代码）。
  接收者可免费在线查看、下载；无需登录/额外付费的公开 GitHub 仓库即对应源码位置。
  本地另有 `dist/wsxy-source-r12.zip`（含 WinDivert 官方源码归档），可按需另行附送。

如果日后取消 GitHub 公开访问或把仓库转为私有，应把源码 zip 补入同一个永久分享，或提供
有效的书面要约；不要把源码设为需要额外付费或单独申请权限才能拿到。不要把公开源码仓库删除。

不允许对 GPL 组件附加额外的法律限制或技术限制（例如禁止反向工程、禁止再分发、限制修改）。
项目自己的代码可以另行选择许可证，但不能缩减 GPL 组件赋予接收者的权利。

## 本次 r12 的对应关系

- 二进制构建时的代码提交：`b3ef56ad2642abbe6e7165d6c0a56105e673dfa1`
  （`refactor: 全仓库标识统一更名为 wsxy`，构建时间 2026-12-27 23:51 +08:00）。
- 本说明、源码打包脚本与 WinDivert 源码归档为随后添加的**文档/打包辅助提交**；它们不改变
  二进制中的可执行代码。随包源码 zip 的工作树包含这些说明与完整源码。
- 实际文件名、SHA-256 与提交以 `dist/` 下的 `wsxy-source-*.zip.sha256` 和源码包内
  `SOURCE-MANIFEST.json` 为准。

## 重新生成对应源码包（每次发布 Windows 包都要做）

请在**干净的 git 工作树**、且已提交全部要发布的源码后进行：

```powershell
cd C:\Users\wangj\Documents\GitHub\wsxy
# 1) 确认构建并生成二进制 zip（需要已经构建好的 upstreams/arknights-live/release/win-unpacked）
python tools\package_windows.py --out dist\Live-v0.3.1-integrated-win-x64-r12.zip
# 2) 生成对应源码 zip（包含 src/、tools/、docs/、third_party/、upstreams/arknights-live/）
python tools\package_sources.py --out dist\wsxy-source-r12.zip `
  --binary-label Live-v0.3.1-integrated-win-x64-r12.zip `
  --build-commit b3ef56ad2642abbe6e7165d6c0a56105e673dfa1
```

`tools/package_sources.py` 会：
1. 拒绝脏工作树（除非显式 `--allow-dirty`，不得用于发行）；
2. 用 `git archive <当前提交>` 打包 `src`、`tools`、`docs`、`third_party`、`upstreams/arknights-live`
   及根目录 package/README 等文件；
3. 在 zip 根目录写入 `SOURCE-README.txt` 与 `SOURCE-MANIFEST.json`（组件、上游、许可证、提交）；
4. 写入同名 `.sha256` 文件。

**不要**把 `dist/` 里的源码 zip 漏发给接收者；如果只发一个群文件，请把源码 zip 一起发，
或在群公告中给出同一批文件的稳定下载位置并确认可长期访问。

## 源码包内容与构建说明

源码包解压后包含一个 `wsxy-source/` 目录，结构与仓库根目录一致：

```
wsxy-source/
  README.md                        使用、开发与打包说明
  package.json / package-lock.json
  src/                             wsxy 工作台、战术推演与悬浮窗集成源码
  tools/                           构建与打包脚本（build-live.mjs、package_windows.py、package_sources.py …）
  docs/                            架构、嵌入上游、GPL-COMPLIANCE 等文档
  third_party/WinDivert-v2.2.2-source.zip   官方未修改源码
  upstreams/arknights-live/        修改后的 Arknights Live fork 完整源码
    vendor/stronghold-sim/         精简同步的推演内核（含 LICENSE / UPSTREAM.json / 本地补丁）
  SOURCE-README.txt
  SOURCE-MANIFEST.json
```

重建环境与步骤（详见 `README.md` 的「开发运行」「构建 Windows x64 免安装包」与
`docs/EMBEDDED.md`）：Windows 10/11 x64、Node.js 22+、npm、Python 3.10+、MSVC C++ 构建工具
（编译 `ak-cap.exe` / `ak-win.exe`）。先在 `upstreams/arknights-live` 安装锁定依赖
（`npm ci`），再在仓库根目录 `npm install`、`npm run build:live`、`python tools/package_windows.py`。
无需构建 StrongholdAssistant，也无需 .NET SDK（r12 二进制不包含它）。

## 给接收者的话（可直接复制到下载说明/群公告）

> 本压缩包内含 GPL-3.0-or-later 的 Arknights Live fork 与 stronghold-sim 推演引擎，以及
> LGPL-3.0-or-later / GPL-2.0-or-later 双许可的 WinDivert 2.2.2。按许可证要求，对应源码
> 已与本压缩包一并提供：`wsxy-source-<commit>.zip`（同一文件夹/同一消息附件）；其内容与
> SHA-256 校验值见 `SOURCE-MANIFEST.json` 与 `.sha256`。你可以为个人用途修改、再分发这些
> GPL 组件；再分发二进制时请同样附带对应源码与许可证文本。StrongholdAssistant 不在本包内，
> 它是另一款独立软件。

## 许可证原文位置

- `upstreams/arknights-live/LICENSE`（GPL-3.0-or-later；二进制包中位于 `resources/LICENSE`）
- `upstreams/arknights-live/LICENSE.upstream`（上游版权与许可说明，如存在）
- `upstreams/arknights-live/vendor/stronghold-sim/LICENSE`（GPL-3.0-or-later；二进制包中位于
  `resources/vendor/stronghold-sim/LICENSE`）
- `upstreams/arknights-live/native/ak-cap/windivert/LICENSE`（WinDivert 双许可完整文本；
  二进制包中位于 `resources/licenses/WinDivert-LICENSE.txt`）
- `LICENSE.electron.txt`、`LICENSES.chromium.html`（二进制包中，Electron/Chromium 声明）
- `third_party/WinDivert-v2.2.2-source.zip/LICENSE`（官方源码包内）

> 本说明是工程合规备忘，不是法律意见。若分发规模扩大或商业模式变化，请让律师复核 GPLv3 /
> LGPLv3 的书面要约、安装信息（User Product）与出口管制等条款。
