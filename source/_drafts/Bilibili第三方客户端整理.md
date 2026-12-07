---
title: "Bilibili第三方客户端整理"
date: 2026-12-07 16:53:30
updated: 2026-12-07 16:53:30
edits: 1
categories: "第三方客户端折腾记录"
---

## Windows 端

### 省流

• 最像 Windows 原生：哔哩助理 Bili.Copilot（WinUI 3）、BiliDesk（WPF）

• 功能最全、更新最勤：BiliSail 哔帆、PiliPlus、PiliAuroraNext

• 最轻的 Web 技术栈：Bili-Space（WebView2 + 原生 JS）、oh-bilibili / zuorn（Tauri）

• 极客 / 手柄 / HTPC：wiliwili（C++）、GiliGili（Rust GPUI）、bbhouse-qt（Qt）

一、活跃维护（近 3 个月有提交）

项目    前端 / UI 技术栈    最后提交    最新发布    备注

哔哩助理 Bili.Copilot    WinUI 3 + XAML + C#/.NET 9（MVVM）    2026-11-29    v0.2612.0.0 预发布（2026-11-29）；稳定版 v2.2505.2.0（2025-05-30）    5.2k★，Win11 原生，libmpv + Win2D 弹幕，商店分发

BiliDesk    WPF + XAML + C#/.NET 10    2026-12-06    v1.9.4（2026-12-06）    828★，LibVLC，便携版 + 安装器，更新很勤

Bili-Space    C++20 Win32 壳 + WebView2 + 原生 JavaScript/HTML/CSS    2026-12-06    v0.1.86（2026-12-03）    249★，保留官方网页播放器/弹幕/登录；PolyForm 非商业许可

BiliSail 哔帆    Flutter/Dart + media_kit    2026-12-07    v1.3.2+7（2026-12-06）    1.1k★，Win x64 + ARM64，MSIX/MSI/EXE

PiliPlus    Flutter/Dart + media_kit    2026-11-14    2.2.1（2026-11-14）    21.9k★，功能最全的 Flutter 系，Windows 便携版 + 安装版

PiliAuroraNext    Flutter/Dart（基于 PiliPlus 2.1.5）    2026-12-06    1.4.4（2026-12-06）    独立播放小窗、弹幕合并；旧仓库 PiliAurora 已归档

PiliBabel    Flutter/Dart    2026-12-05    v3.10.20（2026-12-05）    PiliNara/PiliPlus 分支，AI 全界面与弹幕翻译

bilby    Kotlin Multiplatform + Compose Multiplatform（Material 3 Expressive）    2026-12-01    v1.2.1（2026-11-30）    78★，Windows 为实验性支持，x64/ARM64 MSI

wiliwili    C++ + borealis（nanovg/OpenGL 自绘 UI）    2026-10-31    v1.6.0（2026-04-25）    5.8k★，手柄优先，mpv 播放，PC 全平台

bbhouse-qt    C++ + Qt 6 + QML（FluentUI 风格）    2026-10-13    v2.1.0（2026-10-13）    228★，mpv，杜比视界/HDR；原 Tauri 版已重构为 Qt

Bilibili Client（zuorn）    Tauri 2 + 原生 JS/CSS（无框架、无打包）    2026-10-22    v0.2.2（2026-10-18）    Anime4K WebGL + 外置 MPV 双引擎，Vim 快捷键

oh-bilibili    Tauri 2 + React 19 + TypeScript + Vite + Tailwind 4 + Zustand    2026-12-06    v0.1.5（2026-12-04）    macOS/Windows，WebView2，功能较新

Bili_PC_player    Electron 28 + Vue 3 + Vite    2026-09-18    v2.0.0（2025-11-29）    全局快捷键、本地书签、广告净化；代码量较小

二、新兴 / 实验性 / 源码向

适合愿意自己编译、能接受未签名安装包或功能不完整的人。

项目    前端 / UI 技术栈    最后提交    最新发布    备注

GiliGili    Rust + GPUI    2026-12-07    v0.1.5（2026-12-06）    Win/mac/Linux，GPU 原生绘制

biliguga 哔哩咕嘎    Rust + GPUI + libmpv    2026-11-10    v0.1.2（2026-08-21）    功能覆盖首页/搜索/登录/历史/收藏/评论

rustBiliPC    Rust + gpui-kit（纯原生，无 Electron/WebView/JS）    2026-10-27    无 Release    Windows x64，外置 mpv 播放

BiliCompose    Kotlin Multiplatform + Compose Multiplatform    2026-12-02    无 Release    46★，Win 已适配，目前只有 CI 夜间包

P4rfa1t/Bilibili-Tauri    Tauri 2 + 原生 HTML/CSS/ES Modules    2026-11-04    无 Release    轻量，DASH 双流 + Canvas 弹幕，作者自称“还有很多问题”

sakuradairong/bilidesk    Tauri 2 + React 19 + Vite + Tailwind + shadcn/ui + Zustand    2026-11-29    无 Release    个人自用版，和上面的 BiliDesk 不是同一个项目

bili-rust    Tauri 2 + Leptos 0.8 CSR → WASM    2026-05-07    v0.2.0（2026-05-06）    11★，Rust 全栈前端，比较极客

PiliGlass    Flutter/Dart（PiliPlus 改版）    2026-11-28    无 Release    19★，Liquid Glass + 弹性动效，尚未发 Windows 包

三、停更 / 已归档（还能下载旧版）

项目    前端 / UI 技术栈    最后提交    状态

PiliPala    Flutter/Dart    2025-05-14    13.7k★，已归档；仓库含 Windows runner，但主要面向 Android/iOS

BiliNeo    Flutter/Dart    2024-05-23    已归档，仅番剧相关功能

Bili.Uwp    UWP + XAML + C#    2023-10-30    8k★，已归档，Bili.Copilot 的前身

biliuwp-lite    UWP + XAML + C#    2023-09-14    已归档

BiliStart    WinUI 3 + XAML + C#    2023-02-15    已归档，Win11 专用，完成度低

PiliAurora    Flutter/Dart    2026-11-16    已归档，迁移到 PiliAuroraNext

canisminor1990/bilibili-client    Electron + React（roadhog 脚手架）    2023-12-15    2018 年后无新 Release，老牌 Mini Client

bilibili-ports    Electron + TypeScript    2022-05-24    早期 Electron 移植实验

bilibili.electron    Electron + Vue    2021-10-14    早期仿站项目

BilibiliWPFClient    WPF + C#    2021-03-08    1★，基本不可用

四、相关但不是完整客户端

• 下载器：Bili23-Downloader（Python GUI）、BBDown（C# CLI，已归档）、未雨 Weiyu（Tauri 2 + React 18）、BiliBox（Tauri 2 + React 19）

• 网页增强：BewlyBewly / BewlyCat（浏览器扩展）、Bilibili-Evolved（油猴脚本）

• 非 Windows：msojocs/bilibili-linux（Linux Electron 移植）、BBLL（Android TV）

• 终端 / 命令行：bilicli、bilibili-console 一类 TUI 工具

几点提醒

1. “最后提交”不等于“最新可用版本”：有些仓库一直在改代码但很久没发 Release（如 Bili.Copilot、wiliwili），请以 Release 页为准。
2. 安装包签名：不少项目（GiliGili、oh-bilibili、Bili-Space 等）的 Windows 包未签名，SmartScreen 会拦截，需自行判断。
3. 账号风险：第三方客户端均使用非官方接口，存在风控、限流或失效可能；不要用于破解会员内容或商业用途。
4. 许可证：Bili-Space 是 PolyForm Noncommercial（非 OSI 开源），其余多为 GPL-3.0 或 MIT，二次分发前先看 LICENSE。

如果你告诉我更看重哪一点（原生流畅度、功能全、轻量、还是能折腾），我可以直接帮你缩到 2～3 个候选。