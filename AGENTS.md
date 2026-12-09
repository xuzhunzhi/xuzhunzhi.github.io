# 流浪猫的避难所 · Agent Notes

本仓库遵循全局工作流：`~/.config/opencode/AGENTS.md`（独立复核 → 修改计划 → 计划审阅 → 实施 → 汇报）。

## 仓库特有约束

- 用户未提交的改动（例如 `studio/src-tauri/src/github.rs`）视为用户工作，不覆盖、不夹带提交。
- 博客与 Studio 同仓：主题/脚本改动用 `npx hexo generate` 验证；Studio 前端用 `npm run build`，Rust 用 `cargo check`。
- 修复计划放在 `docs/plans/`，文件名带日期。
- 当前仓库同时包含 Hexo 站点和 Tauri Studio；改任何一侧前先确认影响的是哪一侧。
