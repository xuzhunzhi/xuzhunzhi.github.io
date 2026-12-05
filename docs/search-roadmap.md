# 站内搜索适配规划（预留接口文档）

本文档用于记录「流浪猫的避难所」后续接入客户端站内搜索（`Ctrl/Cmd + K`）的约定与已预留挂载点，避免破坏现有暗黑杂志留白与 PJAX 音频播放架构。

## 1. 已在主题中预留的接口

位于 `themes/straycat/layout/layout.ejs`：

1. **导航栏挂载点**：
   ```html
   <span class="nav-search-slot" id="navSearchSlot" data-search-slot="true" hidden></span>
   ```
   位于 `.site-nav` 末尾。当搜索模块调用 `window.StraycatSearch.register(...)` 后会自动移除 `hidden` 属性，可在该节点内渲染极简搜索图标按钮。

2. **全局搜索适配器接口 (`window.StraycatSearch`)**：
   ```js
   window.StraycatSearch = {
     ready: false,
     indexUrl: '/search.json',
     slotSelector: '#navSearchSlot',
     open: null,
     close: null,
     register(adapter) { /* adapter: { open: Function, close?: Function } */ }
   };
   ```
   - 主题已内置全局 `Ctrl + K` / `Cmd + K` 快捷键监听：只要 `window.StraycatSearch.ready === true`，按下快捷键会自动调用 `window.StraycatSearch.open()`。
   - 搜索结果跳转站内链接时，应调用 `window.pjaxGo(url)` 以保持 `<audio id="bgMusic">` 背景音乐不断流；动态条目可直接调用 `window.openMoment(index)`。

## 2. 推荐索引结构 (`/search.json`)

后续通过 Hexo Generator（`scripts/search-index.js`）在构建时静态生成 `/search.json`，无需后端：

```json
[
  {
    "type": "post",
    "title": "文章标题",
    "url": "/2026/08/30/slug/",
    "date": "2026-08-30",
    "category": "合集名",
    "excerpt": "纯文本摘要或正文前 300 字"
  },
  {
    "type": "dynamic",
    "index": 0,
    "tag": "note",
    "title": "可选标题",
    "date": "2026-09-01 23:10",
    "excerpt": "动态正文"
  }
]
```

## 3. UI 与交互约定

- **样式风格**：复用现有弹窗体系（`#10100e` 底色、`1px solid var(--border-mid)`、`border-top: 2px solid var(--accent)`、`backdrop-filter: blur(10px)`）。
- **键盘导航**：支持 `↑` / `↓` 切换高亮、`Enter` 跳转、`Esc` 关闭。
- **懒加载**：仅在首次点击搜索按钮或按下 `Ctrl/Cmd + K` 时 `fetch(window.StraycatSearch.indexUrl)` 并缓存到内存，不影响首屏加载速度。
