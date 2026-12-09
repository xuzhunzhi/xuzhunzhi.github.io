---
title: "Bilibili第三方客户端整理"
date: 2026-12-07 17:21:51
updated: 2026-12-10 01:17:40
edits: 4
categories: "第三方客户端折腾记录"
---

关于为什么要找Bilibili第三方客户端

一是因为我自己用的多（好像是废话，不用干嘛找第三方客户端）

二是因为官方客户端太重了，一个两个全用Electron这谁受得了

于是开始找第三方客户端用。

自己用过的可能会看心情附上截图

## 第一部分——Windows 端

### 省流

- 正在用：BiliDesk（效率低下，电脑性能够高可以考虑）

![](/images/posts/image_1796635918532.webp)

- 最原生：哔哩助理 Bili.Copilot（WinUI 3）（需要自己构建最新版本）、BiliDesk（WPF）、biliuwp-lite（老牌权威，但是缺少维护，建议自己Fork）
- 更新最勤：BiliSail 哔帆、PiliPlus、PiliAuroraNext
- 最轻的 Web 技术栈：Bili-Space（WebView2 + 原生 JS）、oh-bilibili / zuorn（Tauri）
- 要用手柄：wiliwili（C++）、GiliGili（Rust GPUI）
- 完成度高：BiliDesk（原生前端技术栈，优雅且美观）、PiliPlus（老牌Flutter客户端，功能全面但是在Windows平台上美观度不佳）

### 一、活跃维护（近 3 个月有提交）

| 项目 | 前端 / UI 技术栈 | 最后提交 | 最新发布 | 备注 |
| --- | --- | --- | --- | --- |
| [哔哩助理 Bili.Copilot](https://github.com/Richasy/Bili.Copilot) | WinUI 3 + XAML + C#/.NET 9（MVVM） | 2026-11-29 | v0.2612.0.0 预发布（2026-11-29）；稳定版 v2.2505.2.0（2025-05-30） | 5.2k★，Win11 原生，libmpv + Win2D 弹幕，商店分发 |
| [BiliDesk](https://github.com/ABING1111/BiliDesk) | WPF + XAML + C#/.NET 10 | 2026-12-06 | v1.9.4（2026-12-06） | 828★，LibVLC，便携版 + 安装器，更新很勤 |
| [Bili-Space](https://github.com/GuqiGG/Bili-Space) | C++20 Win32 壳 + WebView2 + 原生 JavaScript/HTML/CSS | 2026-12-06 | v0.1.86（2026-12-03） | 249★，保留官方网页播放器/弹幕/登录；PolyForm 非商业许可 |
| [BiliSail 哔帆](https://github.com/CKopoer/BiliSail) | Flutter/Dart + media_kit | 2026-12-07 | v1.3.2+7（2026-12-06） | 1.1k★，Win x64 + ARM64，MSIX/MSI/EXE |
| [PiliPlus](https://github.com/bggRGjQaUbCoE/PiliPlus) | Flutter/Dart + media_kit | 2026-11-14 | 2.2.1（2026-11-14） | 21.9k★，功能最全的 Flutter 系，Windows 便携版 + 安装版 |
| [PiliAuroraNext](https://github.com/wallpap/PiliAuroraNext) | Flutter/Dart（基于 PiliPlus 2.1.5） | 2026-12-06 | 1.4.4（2026-12-06） | 独立播放小窗、弹幕合并；旧仓库 PiliAurora 已归档 |
| [PiliBabel](https://github.com/SiqYin/PiliBabel) | Flutter/Dart | 2026-12-05 | v3.10.20（2026-12-05） | PiliNara/PiliPlus 分支，AI 全界面与弹幕翻译 |
| [bilby](https://github.com/NihilDigit/bilby) | Kotlin Multiplatform + Compose Multiplatform（Material 3 Expressive） | 2026-12-01 | v1.2.1（2026-11-30） | 78★，Windows 为实验性支持，x64/ARM64 MSI |
| [wiliwili](https://github.com/xfangfang/wiliwili) | C++ + borealis（nanovg/OpenGL 自绘 UI） | 2026-10-31 | v1.6.0（2026-04-25） | 5.8k★，手柄优先，mpv 播放，PC 全平台 |
| [bbhouse-qt](https://github.com/endcloud/bbhouse-tauri-qt) | C++ + Qt 6 + QML（FluentUI 风格） | 2026-10-13 | v2.1.0（2026-10-13） | 228★，mpv，杜比视界/HDR；原 Tauri 版已重构为 Qt |
| [Bilibili Client（zuorn）](https://github.com/zuorn/bilibili-client) | Tauri 2 + 原生 JS/CSS（无框架、无打包） | 2026-10-22 | v0.2.2（2026-10-18） | Anime4K WebGL + 外置 MPV 双引擎，Vim 快捷键 |
| [oh-bilibili](https://github.com/TTAWDTT/oh-bilibili) | Tauri 2 + React 19 + TypeScript + Vite + Tailwind 4 + Zustand | 2026-12-06 | v0.1.5（2026-12-04） | macOS/Windows，WebView2，功能较新 |
| [Bili_PC_player](https://github.com/Billy636/Bili_PC_player) | Electron 28 + Vue 3 + Vite | 2026-09-18 | v2.0.0（2025-11-29） | 全局快捷键、本地书签、广告净化；代码量较小 |

### 二、新兴 / 实验性 / 源码向

适合愿意自己编译、能接受未签名安装包或功能不完整的人。

| 项目 | 前端 / UI 技术栈 | 最后提交 | 最新发布 | 备注 |
| --- | --- | --- | --- | --- |
| [GiliGili](https://github.com/mengdehong/GiliGili) | Rust + GPUI | 2026-12-07 | v0.1.5（2026-12-06） | Win/mac/Linux，GPU 原生绘制 |
| [biliguga 哔哩咕嘎](https://github.com/jlvihv/biliguga) | Rust + GPUI + libmpv | 2026-11-10 | v0.1.2（2026-08-21） | 功能覆盖首页/搜索/登录/历史/收藏/评论 |
| [rustBiliPC](https://github.com/ArrowMeo2088/rustBiliPC) | Rust + gpui-kit（纯原生，无 Electron/WebView/JS） | 2026-10-27 | 无 Release | Windows x64，外置 mpv 播放 |
| [BiliCompose](https://github.com/linzhelan/BiliCompose) | Kotlin Multiplatform + Compose Multiplatform | 2026-12-02 | 无 Release | 46★，Win 已适配，目前只有 CI 夜间包 |
| [P4rfa1t/Bilibili-Tauri](https://github.com/P4rfa1t/Bilibili-Tauri) | Tauri 2 + 原生 HTML/CSS/ES Modules | 2026-11-04 | 无 Release | 轻量，DASH 双流 + Canvas 弹幕，作者自称“还有很多问题” |
| [sakuradairong/bilidesk](https://github.com/sakuradairong/bilidesk) | Tauri 2 + React 19 + Vite + Tailwind + shadcn/ui + Zustand | 2026-11-29 | 无 Release | 个人自用版，和上面的 BiliDesk 不是同一个项目 |
| [bili-rust](https://github.com/chanmaoganda/bili-rust) | Tauri 2 + Leptos 0.8 CSR → WASM | 2026-05-07 | v0.2.0（2026-05-06） | 11★，Rust 全栈前端，比较极客 |
| [PiliGlass](https://github.com/Xstars3279/PiliGlass) | Flutter/Dart（PiliPlus 改版） | 2026-11-28 | 无 Release | 19★，Liquid Glass + 弹性动效，尚未发 Windows 包 |

### 三、停更 / 已归档（还能下载旧版）

| 项目 | 前端 / UI 技术栈 | 最后提交 | 状态 |
| --- | --- | --- | --- |
| [PiliPala](https://github.com/guozhigq/pilipala) | Flutter/Dart | 2025-05-14 | 13.7k★，已归档；仓库含 Windows runner，但主要面向 Android/iOS |
| [BiliNeo](https://github.com/Predidit/BiliNeo) | Flutter/Dart | 2024-05-23 | 已归档，仅番剧相关功能 |
| [Bili.Uwp](https://github.com/Richasy/Bili.Uwp) | UWP + XAML + C# | 2023-10-30 | 8k★，已归档，Bili.Copilot 的前身 |
| [biliuwp-lite](https://github.com/xiaoyaocz/biliuwp-lite) | UWP + XAML + C# | 2023-09-14 | 已归档 |
| [BiliStart](https://github.com/BlameTwo/BiliStart) | WinUI 3 + XAML + C# | 2023-02-15 | 已归档，Win11 专用，完成度低 |
| [PiliAurora](https://github.com/wallpap/PiliAurora) | Flutter/Dart | 2026-11-16 | 已归档，迁移到 PiliAuroraNext |
| [canisminor1990/bilibili-client](https://github.com/canisminor1990/bilibili-client) | Electron + React（roadhog 脚手架） | 2023-12-15 | 2018 年后无新 Release，老牌 Mini Client |
| [bilibili-ports](https://github.com/lennondotw/bilibili-ports) | Electron + TypeScript | 2022-05-24 | 早期 Electron 移植实验 |
| [bilibili.electron](https://github.com/Q-Tai-mu/bilibili.electron) | Electron + Vue | 2021-10-14 | 早期仿站项目 |
| [BilibiliWPFClient](https://github.com/WZERRORS/BilibiliWPFClient) | WPF + C# | 2021-03-08 | 1★，基本不可用 |

### 四、相关但不是完整客户端

- 下载器：Bili23-Downloader（Python GUI）、BBDown（C# CLI，已归档）、未雨 Weiyu（Tauri 2 + React 18）、BiliBox（Tauri 2 + React 19）
- 网页增强：BewlyBewly / BewlyCat（浏览器扩展）、Bilibili-Evolved（油猴脚本）
- 非 Windows：msojocs/bilibili-linux（Linux Electron 移植）、BBLL（Android TV）
- 终端 / 命令行：bilicli、bilibili-console 一类 TUI 工具

## 第二部分，Android

未完待续喵