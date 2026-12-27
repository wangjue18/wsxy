# WinDivert 抓包后端（默认）

2026-12-25 的接入：在内置 Arknights Live 的 `ak-cap.exe` 中新增
`--backend windivert`。这是不依赖 Npcap、可随 WSXY 分发的被动抓包路径，现已设为默认抓包后端；设置中仍可切换到自动回退、Npcap 或 Windows 原生免驱动（ETW）。

## 当前接入

- 原生实现：`upstreams/arknights-live/native/ak-cap/ak-cap.c`。通过 `LoadLibraryExW`
  从 `ak-cap.exe` 同目录加载 `WinDivert.dll`；只用 `WINDIVERT_FLAG_SNIFF | WINDIVERT_FLAG_RECV_ONLY`
  被动嗅探，不丢包、不改包、不注入。
- 驱动与 DLL：`native/ak-cap/windivert/x64/` 下为官方 WinDivert 2.2.2
  原始发行文件；`scripts/build-capturer.js` 在编译或复用 `bin/ak-cap.exe` 时复制到 `bin/`。
  `electron-builder.yml` 与 WSXY 打包脚本将其放入 `resources/bin/`，许可证放入
  `resources/licenses/WinDivert-LICENSE.txt`。
- Arknights Live 的「设置 → 抓包与监听 → 抓包方式」默认选中「WinDivert（默认）」。
  可选三种范围：`windivert:all`（默认）、`windivert:loopback`（仅本机回环）
  与 `windivert:physical`（仅非回环网卡）。本机实测进入对局后游戏直接走 Wi‑Fi 连对局服
  （`47.117.51.184:6001`、`101.133.106.40:6101`），此时应使用默认的 `windivert:all`
  或 `windivert:physical`；`loopback` 只适合排查本地代理自身流量，抓不到这局的实际对局帧。
- 命令行等价形式：

  ```powershell
  ak-cap.exe -q --backend windivert --ports 6100-6109 -i all `
    -a duration:10 -w battle.pcapng
  ```

  其中 `-i loopback`、`-i physical` 或 `-i all` 决定 WinDivert 的过滤范围。

## 实测结果（本机 Wi‑Fi + AbysswalkerCore）

测试时账号已提升为管理员，WinDivert 2.2.2 驱动由 DLL 自动加载；抓包数据为 DLT_RAW(101)
IPv4/TCP，用户态只写入匹配 `--ports` 的包。

| 场景 | 范围 / 过滤 | 帧统计 | 结果 |
|---|---|---|---|
| 探针，无游戏 | 全部 TCP / NETWORK | 816 包：出站 633、入站 183；其中回环出站 495、回环入站 0 | 能看到 Wi‑Fi 入站；回环按 WinDivert 文档只报 outbound |
| 真实 Wi‑Fi 请求 | `windivert:physical`，端口 80 | 20 包：c2s 10、s2c 10 | 192.168.31.38:50682→1.1.1.1:80，独立解析 pcapng 同时看到 `GET / HTTP/1.0` 与 `HTTP/1.1 301` |
| 真实 AbysswalkerCore 本地代理 | `windivert:loopback`，端口 33210 | 123 包：c2s 63、s2c 60，全部为 loopback | 当前实际代理进程的流量双向均到手 |
| 合成游戏端口回环流量 | `windivert:loopback`，端口 6101 | 11 包：c2s 6、s2c 5 | 独立解析看到 `HELLO-FROM-GAME` 与 `REPLY-FROM-PROXY`，协议方向完整 |
| Arknights.exe 实际进程套接字 | `windivert:loopback`，按 PID 52032 的本地端口过滤 | 10 秒抓到 4 包 | 2 包 33210→Arknights（1 字节）、2 包 Arknights→33210；进程处于大厅，未进入对局 |
| 真实对局（标准模拟，`windivert:loopback`） | `windivert:loopback`，6000-6009/6100-6109 | 180 秒 0 包 | 进对局后游戏改为直连 Wi‑Fi 对局服，未走本地回环 |
| **真实对局（标准模拟，`windivert:all`）** | `windivert:all`，6000-6009/6100-6109 | **295 包：c2s 187、s2c 108，loopback 0** | 帧重组得到 **114 帧（c2s 56、s2c 58）**；包含 s2c `302/310/354/366`、c2s `311/317/327/335/371` 等业务帧 |

在 `Arknights.exe` 已运行且进入真实对局后，把 WinDivert 抓包结果交给 LiveEngine，
成功还原到 `phase=prep / round=2 / mySeat=1 / board=4 / shop=1`，`push` 无错误。
这证明真实对局的上下行业务帧已经可用。当前尚未把该包接入 WSXY 的摆位计算链路并
对三目标摆位做一次实机点击验证。

## 已知边界

- 目前只解析 IPv4/TCP；IPv6、非首片分片不写入，沿用 Live 的 TCP-only 路径。
- WinDivert 是内核驱动，首次 `WinDivertOpen` 需要管理员权限；驱动在首次打开时自动安装。
  `ak-cap.exe` 原有的 UAC 提权入口未改变。
- 若本地代理也转发游戏端口，`windivert:all` 可能重复捕获内层与外层流量；本次真实对局
  的 295 包全部是非回环 Wi‑Fi 帧、没有重复。若代理路径出现重复或解码异常，可切换到 `windivert:physical`、`windivert:loopback`、自动回退、Npcap 或 ETW。
- WinDivert 采用 LGPL-3.0-or-later / GPL-2.0-or-later 双许可；发行时需保留许可证文本。
  `WinDivert.dll` / `WinDivert64.sys` 为未经修改的官方 2.2.2 文件。

## 根目录发行包与界面验证

2026-12-26 用新版 Live 重新生成根目录 `dist/WSXY-v0.3.0-win-x64.zip` 及 SHA-256，并解压回
`dist/WSXY-v0.3.0-win-x64/`。在该历史构建的 WSXY 界面中选择「抓包方式 = WinDivert」和
「WinDivert · 全部流量」，Live 状态显示「对局中」并持续解码。WSXY 的「战术推演 → 跟随实时局面」
在新一局从开局完整捕获后，于第 9 回合休整期自动触发三目标摆位，结果显示
`战场#01(规程) · 12 套摆位 × 2 次推演 · 22 名预计敌人 · 本次搜索范围内排名`。
该次界面验证截图保存在工作区 `windivert-evidence/wsxy-live-round9-result.webp`。
