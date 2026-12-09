# 修复后续批次（6 条）

日期：2026-12-08
范围：第一批列出的 6 条后续问题。第 6 条 SW 核心已由第一批 #7 解决，本批只补注册参数/旧缓存生效延迟；其余 5 条为数据安全/静默失败类问题。

本批额外纳入两个与 #1/#5 直接相关的必要子项，否则修复不完整：

- 前端 `useStudioStore` 的第二层空回退（与 #1 同源）
- `GalleryPage` 的同名图片碰撞（与 #5 同源）
- `App.tsx` 的同步确认文案（与 #2 的“同步会丢弃队列”直接相关）

不纳入本批（第三批候选）：

- `fetch_md_dir` 使用 Contents API 的 1,000 文件上限/无分页
- SW 缓存容量上限/淘汰
- 编辑器本地状态与清空队列后的界面一致性

## 修改顺序

1. `parse_json_or` + 前端形状校验（#1）
2. `staged` 生命周期 + push 前 HEAD 校验（#2）
3. >1MB 文件改 raw 获取（#3）
4. 递归 tree `truncated` 处理（#4）
5. 同名图片唯一命名（#5，Moments + Gallery）
6. SW 注册参数/更新检查（#6）

Rust 侧 1、2、3、4 都改 `github.rs`，按顺序做。

---

## 1. `parse_json_or` 解析失败必须报错 + 前端形状校验（#1）

文件：
- `studio/src-tauri/src/github.rs:148-153`（`parse_json_or`）
- `github.rs:287-297`（调用点）
- `studio/src/store/useStudioStore.tsx:220-239`（前端二次降级）

当前问题：
- `None`（404）和 `Some(坏 JSON)` 都回退成 `{}`/`[]`。
- 前端 `Array.isArray(x) ? x : []`、`site || {}` 又把“合法 JSON 但形状不对”降级成空。
- 同步仍提示成功，用户随后保存会把远端整份数据覆盖成空。

改法：
- Rust `parse_json_or` 改为返回 `Result<Value, String>`：
```rust
fn parse_json_or(opt: Option<String>, fallback: Value, label: &str) -> Result<Value, String> {
    match opt {
        Some(s) => serde_json::from_str(s.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("解析 {label} 失败: {e}")),
        None => Ok(fallback),
    }
}
```
- `github_pull_blog` 的 11 个字段用 `?` 传播，`label` 用文件名（`site.json`、`dynamics.json` 等）。
- 前端增加形状校验：
```ts
function expectArray<T>(value: unknown, label: string): T[] {
  if (!Array.isArray(value)) throw new Error(`${label} 格式异常`);
  return value as T[];
}
function expectObject<T extends object>(value: unknown, label: string): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} 格式异常`);
  }
  return value as T;
}
```
- `syncFromGitHub` 用 `expectArray`/`expectObject` 替代所有 `Array.isArray(...) ? ... : []`、`pulled.site || {}`、`pulled.gallery?.albums` 的静默降级。
- `gallery` 先 `expectObject`，再 `expectArray(gallery.albums, "gallery.albums")`。
- 任一校验失败：抛错 → `syncFromGitHub` catch → toast 同步失败；不 `setBlog`、不更新 base。

验证：
- 构造坏 JSON 的 `_data/*.json`：同步报错，不显示空数据。
- 构造“合法 JSON 但类型错误”（如 dynamics 写成对象）：前端报错，不降级为空。
- 缺失的可选文件（404）：仍按 fallback 正常空回退。
- `cargo check` + `npm run build`。

## 2. `staged` 生命周期 + push 前 HEAD 校验（#2）

文件：
- `studio/src-tauri/src/github.rs`：`PulledBlogData`、`github_pull_blog`、`github_push_atomic` 签名
- `studio/src/lib/tauri.ts`：`PulledBlogData`、`githubPushAtomic`
- `studio/src/store/useStudioStore.tsx`：`syncFromGitHub`、`connectVault`、`pushToGitHub`、`baseShaRef`
- `studio/src/App.tsx:131-142`：同步确认文案

当前问题：
- `syncFromGitHub` 成功后只更新 `blog`/`base`，不清 `staged`。
- `connectVault` 重置 `blog`/`base`，但不清 `staged`。
- 跨设备场景：本机旧队列可能覆盖他机刚推的内容；换仓库时旧队列可能推到新仓库。

改法：
- Rust：
  - `PulledBlogData` 增加 `head_sha: String`。
  - `github_pull_blog` 拉取分支 HEAD（`GET /git/ref/heads/{branch}`），解析 `object.sha` 填入。
  - `github_push_atomic` 增加参数 `expected_head_sha: Option<String>`；在拿到当前 `head_sha` 后：
```rust
if let Some(expected) = expected_head_sha {
    if !expected.is_empty() && expected != head_sha {
        return Err("远端已更新，请先同步后再推送".to_string());
    }
}
```
- TS：
  - `PulledBlogData.head_sha: string`。
  - `githubPushAtomic(config, message, changes, expectedHeadSha)`，invoke 时传 `expectedHeadSha`。
- Store：
  - 增加 `baseShaRef = useRef<string>("")`。
  - `syncFromGitHub` 成功后的顺序必须是：拉取 → 前端形状校验（可能 throw）→ `setBlog` → `baseBlogRef` → `baseShaRef` → `setStaged({})`。校验失败时不得清队列。
  - `syncFromGitHub` 成功时无条件 `setStaged({})`；不要读闭包里的 `staged`（避免陈旧闭包/额外依赖），App 的同步确认文案必须同步改为“未推送更改将被丢弃”。
  - `connectVault`：`setStaged({})`、`baseShaRef.current = ""`，再同步。
  - `disconnectVault`：`baseShaRef.current = ""`。
  - `pushToGitHub`：若 `!baseShaRef.current` 抛“请先同步”；调用 `githubPushAtomic(..., baseShaRef.current)`；成功后 `baseShaRef.current = res.commit_sha`（noop 时也更新为返回的 head，保持当前）。
- `App.tsx:131-142`：把同步确认从“刷新当前数据”改成明确会丢弃队列，例如：
  - `title: "同步将丢弃未推送更改"`
  - `message: \`队列中 ${stagedCount} 项未推送更改将被丢弃，且无法恢复。确认继续？\``
  - `confirmText: "丢弃并同步"`
- 注意：`github_pull_blog` 的内容请求和 HEAD 请求不是同一时刻；`baseShaRef` 与 `blog` 可能不是同一 commit。单人博客可接受，作为 best-effort 守卫；若收紧，先取 ref，再用该 sha 作为内容请求的 `ref`。
- 空仓库（无 commit）时 `GET /git/ref/heads/{branch}` 返回 404，同步会报错；这是预期，因为推送本来也需要 HEAD/base tree。branch 也要按 `/` 分段编码，与 `github_push_atomic:330-335` 一致。
- 注意：`syncFromGitHub` 清 `staged` 是“丢弃未推送本地改动”的明确策略；App 的同步确认文案必须提示。若以后要保留队列，需要单独的 rebase 设计，不在本批。

验证：
- 本机 stage → 模拟远端 HEAD 变化 → 推送应报“远端已更新”，不创建 commit。
- 同步成功后队列清空，base SHA 更新。
- 换仓库前有队列 → connectVault 清空，不能把旧队列推到新仓库。
- `cargo check` + `npm run build`。

## 3. >1MB 文件改 raw 获取（#3）

文件：`studio/src-tauri/src/github.rs:74-121`

当前问题：
- 默认 `Accept: application/vnd.github+json` 请求 1–100MB 文件会返回 **403 `too_large`**，不是 `content: ""` / `encoding: "none"`；`content: ""` 只在 `object` 媒体类型下出现。
- 现有 `!is_success()` 分支直接报 `读取 {path} 返回 403`，所以不能靠 `encoding == "none"` 判定。
- 当前最大文件 7.8KB，暂不可达，但属潜伏。

改法：
- 在 `!is_success()` 分支识别 403 + body 含 `too_large`（或 `1 MB`）：
  - 对同一 URL 重发一次请求，`Accept: application/vnd.github.raw+json`，读取 `res.text()`，去 BOM 后返回。
  - 其它 403 仍按普通错误返回。
  - raw 请求非 2xx：返回 `Err`。
- 正常小文件仍走 base64 解码，不改默认 client 的 Accept 头。
- >100MB 由 GitHub 拒绝，返回可读 `Err`，不要尝试下载。
- 媒体类型必须用官方拼写 `application/vnd.github.raw+json`，不要写 `application/vnd.github.raw`。

验证：
- 用 curl/临时日志确认默认 Accept 下 >1MB 文件确实返回 403 `too_large`。
- 造一个 >1MB 的 Markdown 测试文件，同步后正文完整，不是空文章。
- 0 字节文件仍返回空字符串且不触发 raw；正常小文件仍走 base64。
- `cargo check`。

## 4. 递归 tree `truncated` 处理（#4）

文件：`studio/src-tauri/src/github.rs:372-419`

当前问题：
- 删除校验拉 `?recursive=1`，未检查 `truncated`。
- 截断时真实存在的待删文件不在集合里 → 被当成“远端不存在”跳过；混合场景仍提示成功。

改法：
- 解析 tree 响应时读取 `truncated`：
```rust
let truncated = rt_json["truncated"].as_bool().unwrap_or(false);
```
- 若 `truncated == true`：不要用不完整集合；标记 `tree_truncated = true`。
- 若 tree 请求失败/JSON 解析失败，或 `rt_json["tree"]` 不是数组：标记 `tree_fetch_failed = true`。
- 删除项处理：
  - `tree_fetch_failed`：返回 `Err("无法校验远端路径，已中止删除")`，不要猜。
  - `tree_truncated`：对每个待删 path 单独 `GET /repos/{owner}/{repo}/contents/{path}?ref={branch}`：
    - 200 → 存在；
    - 404 → 不存在，跳过；
    - 403 + body 含 `too_large` → 视为存在（文件 >1MB，不能误判为不存在）；
    - 其它（403/429/5xx）→ 返回 `Err`，不得当作不存在。
  - 正常完整 tree：沿用 `remote_paths` 集合。
- 增加 `async fn path_exists(...) -> Result<bool, String>` 辅助函数。
- `path_exists` 必须按 `/` 分段做 percent-encoding（复用 `fetch_text_file:79-83` 的逻辑）；文件名里的 `?`、`#`、`%` 不能被当成 query/fragment，否则会误判 404 并静默跳过真实删除。

验证：
- 正常小仓库删除行为不变。
- 模拟 `truncated: true`：真实路径通过逐路径探测被保留/删除正确；不存在的路径跳过。
- 模拟 tree 请求失败：删除应报错，不静默。
- `cargo check`。

## 5. 同名图片唯一命名（#5）

文件：
- `studio/src/pages/MomentsPage.tsx:140-152`
- `studio/src/pages/GalleryPage.tsx:80-107`
- 参考 `studio/src/pages/PostsPage.tsx:452-456` 的既有写法

当前问题：
- `replaceImageExt(f.name, ext)` 只保留原名；批量同名图片命中同一 staged path，后者覆盖前者。
- `images`/`newPhotos` 仍记录两条相同路径 → 重复显示、丢图。

改法：
- `MomentsPage.handleAddFiles`：
  - 改为 `for (let i = 0; i < files.length; i++)`，循环前生成 `const stamp = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;`。
  - `const safeName = replaceImageExt(`${stamp}_${i}_${f.name || "moment"}`, ext);`
- `GalleryPage.handleUploadPhotos`：
  - 改为带索引循环，循环前生成同样的 `stamp`。
  - `const safeName = replaceImageExt(`${stamp}_${i}_${f.name || "photo"}`, ext);`
  - `thumbName` 继续由 `safeName` 派生。
- 不改变 `replaceImageExt` 的通用行为；只在使用点加唯一前缀。
- 如果未来需要内容去重，另做；本批只保证不覆盖。

验证：
- 同时上传两张不同内容的 `image.jpg`：生成两个不同文件，两个条目；删一张不影响另一张。
- 相册缩略图同样不碰撞。
- `npm run build`。

## 6. SW 注册参数/更新检查（#6）

文件：`themes/straycat/layout/layout.ejs:805-812`

当前问题：
- SW 核心已改为 SWR + v3，但 `register('/sw.js')` 没带 `updateViaCache: 'none'`；GitHub Pages 对 `/sw.js` 有缓存，老访客可能长时间仍跑 v2 的 Cache-First。

改法：
```js
window.addEventListener('load', function () {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
    .then(function (reg) {
      if (reg.update) reg.update().catch(function () {});
      return navigator.serviceWorker.ready;
    })
    .then(prewarm)
    .catch(function () {});
});
```
- 保留 `window.addEventListener('load', …)` 包裹，不要把注册提前到 DOM 就绪前。
- `reg.update()` 必须 `.catch`，否则离线时会变成 unhandled rejection。
- 不修改 `sw.js` 的 fetch/缓存逻辑（已通过第一批验收）。
- 缓存容量/淘汰不在本批。
- 已知取舍：`prewarm` 在 `ready` 之后执行，首次升级时可能仍由旧 SW 控制，缩略图会写进 v2 再被 v3 删除；不影响正确性，接受。

验证：
- 部署后 DevTools → Application → Service Workers，确认注册参数为 `updateViaCache: none`。
- 触发 update 后新 SW 生效，缓存变为 v3。
- 老访客最终能拿到 v3；无法在本地完全模拟 GitHub Pages 缓存，需部署后观察。

---

## 验证矩阵

| 项 | 命令/操作 | 期望 |
|---|---|---|
| Rust | `cd studio/src-tauri && cargo check` | 通过 |
| 前端 | `cd studio && npm run build` | 通过 |
| 博客 | `npx hexo generate` | 通过；image_meta 恢复 |
| 坏 JSON | 构造坏 `_data` 文件 | 同步报错，不空回退 |
| 形状错误 | dynamics 写成对象 | 前端报错，不降级 |
| HEAD 冲突 | 远端 HEAD 变化后推送 | 报“远端已更新”，不建 commit |
| 换仓库 | 有队列时 connectVault | 队列清空，不推旧仓库 |
| 同步文案 | 有队列时点同步 | 弹窗明确“未推送更改将被丢弃” |
| >1MB 前提 | 默认 Accept 请求 1MB+ 文件 | 返回 403 `too_large` |
| >1MB 修复 | 1MB+ Markdown | 走 raw+json，正文完整 |
| 0 字节 | 空文件 | 返回空串，不触发 raw |
| truncated | 模拟 truncated | 逐路径校验，不静默跳过 |
| 特殊文件名 | 删除含 `?`/`#` 的路径 | 探测命中，不误判 404 |
| 同名图 | 两张 image.jpg | 两个文件、两个条目 |
| 跨相册同名 | 两个相册各一张 image.jpg | 路径不碰撞 |
| noop | 全跳过删除 | 提示无需推送，baseSha 正确 |
| 连续推送 | 推送成功后再改一项再推 | 不误报 HEAD 冲突 |
| 正常回归 | 现有 9 个 `_data` + 缺失 `_drafts` | 正常同步，不误报 |
| SW 注册 | DevTools | updateViaCache none，v3 生效，无 unhandled rejection |

## 回滚

- 按文件回滚；#2 涉及 Rust/TS 类型和 push 参数，若出问题优先回退 #2。
- #4 的逐路径探测会增加删除时的请求数，只在 truncated 时触发；若出问题可先回退为报错而不是探测。
- 不提交、不推送；保留第一批和用户的未提交改动。
