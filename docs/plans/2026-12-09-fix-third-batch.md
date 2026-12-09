# 修复第三批（4 项）

日期：2026-12-09
范围：第三批复核确认的 4 项。第 4 项 SW 缓存淘汰延后，不在本批。

- #3 HEAD/内容同一快照（高）
- #5 清空队列/同步后编辑器本地状态复位（高）
- #1 必填 `_data` 文件 404 报错（中）
- #2 `fetch_md_dir` 达到 1,000 项时显式报错（低，仅检测）

不纳入本批：

- SW 缓存容量/淘汰（当前 57 张图，等有真实体积数据再做）
- Trees+Blobs 全量重写（独立重构）
- 图片内容哈希命名（跨构建/上传/模板，收益仅“首访即新”）
- 第三批之外的其他项

## 修改顺序

1. #3 HEAD 快照（Rust）
2. #1 必填 `_data` 404（Rust，与 #3 同函数族）
3. #2 1,000 检测（Rust）
4. #5 编辑器状态复位（TS，独立）

---

## 1. HEAD/内容同一快照（#3）

文件：`studio/src-tauri/src/github.rs`

当前问题：
- `github_pull_blog` 先用 `?ref={config.branch}` 并行拉 11 个 `_data`、posts、drafts，最后才 `GET /git/ref/heads/{branch}` 取 HEAD。
- 两次请求之间若有他人提交，`blog` 是旧/混合快照，`baseShaRef` 却是新 HEAD；第二批的 `expected_head_sha` 守卫会放行，推送用旧整份数组覆盖他人提交。

改法：
- 把 HEAD 请求前移到 `github_pull_blog` 开头，拿到 `head_sha`。
- `fetch_text_file` 增加 `ref_sha: &str` 参数，URL 的 `?ref=` 用 `ref_sha`，不再用 `config.branch`。
- `fetch_md_dir` 增加 `ref_sha: &str` 参数；目录列表和其中每篇 md 的请求都用 `ref_sha`。
- `spawn_fetch` 闭包捕获 `head_sha.clone()`；`fetch_md_dir` 内部 futures 用 owned String。
- 借用检查：若 `spawn_fetch` 捕获 `&head_sha`，构造 `PulledBlogData` 前 `drop(spawn_fetch)`；或让 `spawn_fetch` 按值接收 `sha: String`。`ref_sha` 统一走 `encode_path_segments`/`urlencoding::encode`，与 `path_exists` 保持一致。
- `PulledBlogData.head_sha` 仍返回同一个 `head_sha`。
- 空仓库 HEAD 404 仍按现有行为报错（预期）。

验证：
- 双设备/两次提交：同步期间远端新增提交，`blog` 与 `baseShaRef` 必须来自同一 commit；推送不会覆盖新增提交。
- 同步后 `git log` / GitHub HEAD 与 `PulledBlogData.head_sha` 一致。
- `cargo check`。

## 2. 必填 `_data` 404 报错（#1）

文件：`studio/src-tauri/src/github.rs:214-220`、`:379-389`

当前问题：
- `parse_json_or` 对 `None`（404）返回 fallback；`site.json` 等必填文件缺失会得到 `{}`，用户保存设置可能把远端覆盖成空。
- 第二批已让“坏 JSON”报错，只剩 404 回退这一半。

改法：
- `parse_json_or` 增加 `required: bool` 参数：
```rust
fn parse_json_or(
    opt: Option<String>,
    fallback: Value,
    label: &str,
    required: bool,
) -> Result<Value, String> {
    match opt {
        Some(s) => serde_json::from_str(s.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("解析 {label} 失败: {e}")),
        None if required => Err(format!("缺少必填文件 {label}")),
        None => Ok(fallback),
    }
}
```
- 必填：`site.json`、`dynamics.json`、`gallery.json`、`pinned.json`、`collections.json`、`friends.json`、`music.json`、`watching.json`。
- 可选：`dynamics-drafts.json`、`watching-drafts.json`、`gallery-drafts.json`。
- 调用点补 `required` 参数；必填 404 → `Err`，同步失败、不写 blog/base/baseSha。
- 说明：Studio 本身不支持初始化空仓库（push 也需要 HEAD/base tree），必填 404 报错属既有能力边界；`?` 传播只会报第一个缺失文件，本批不收集全部。

验证：
- 临时移除/重命名必填 `site.json`：同步报“缺少必填文件 site.json”，不显示空数据。
- 缺失 `watching-drafts.json`：仍能正常同步（空回退）。
- `cargo check` + `npm run build`。

## 3. `fetch_md_dir` 1,000 项检测（#2）

文件：`studio/src-tauri/src/github.rs:257-303`

当前问题：
- Contents API 目录上限 1,000 项，超出只返回前 1,000、不报错、不分页。
- 当前 4 篇文章，远不可达；但静默漏文章是潜在问题。

改法（只做检测，不重写）：
- 解析 `arr` 后：
```rust
if arr.len() >= 1000 {
    return Err(format!(
        "目录 {dir} 共 {n} 项，已达 GitHub Contents API 的 1000 项上限；请拆分目录或改用 Git Trees API",
        n = arr.len()
    ));
}
```
- 不要在本批改成 Trees+Blobs；只把“静默截断”变成显式错误。
- 999 项仍正常处理；恰好 1,000 项无法区分“完整”与“截断”，按保守误报处理，文案要告诉用户下一步怎么做。

验证：
- mock 1,000 项数组：返回 Err，不静默。
- 999 项：正常。
- `cargo check`。

## 4. 清空队列/同步后编辑器状态复位（#5）

文件：
- `studio/src/store/useStudioStore.tsx`：`blogEpoch`、`clearStaging`、`syncFromGitHub`、`connectVault`、`disconnectVault`
- `studio/src/pages/PostsPage.tsx`：载入 effect、localStorage 草稿
- `studio/src/pages/MomentsPage.tsx`：composer 状态

当前问题：
- `clearStaging`/`syncFromGitHub` 只回滚 `blog`，`PostsPage` 的本地 `title`/`markdown` 不重置；载入 effect 依赖只有 `[activePost?.file]`，文件名不变就不重跑。
- `localStorage` 草稿仍在，切走再切回会恢复已回滚内容并 toast，随后保存/暂存会重新入队。
- `MomentsPage` 的 composer 同样不重置。

改法：
- Store：
  - 增加 `blogEpoch` state（number）并暴露到 context。
  - `clearStaging` 在真正 `setBlog(base)` 后 `setBlogEpoch(e => e + 1)`；没有 base、只清队列时不必递增。
  - `unstageFile` 在两处真正 `setBlog` 后都要 `setBlogEpoch(e => e + 1)`：文章整组回滚（`setBlog(prev => ({ ...prev, posts: base.posts }))`）和 `_data` slice 恢复；`noBase` 分支不递增。
  - `syncFromGitHub` 成功（setBlog/base/baseSha/setStaged 之后）`setBlogEpoch(e => e + 1)`。
  - `disconnectVault` 重置 blog 后也递增，避免编辑器残留旧仓库内容。
- `PostsPage`：
  - 从 store 取 `blogEpoch`。
  - 增加 `lastBlogEpochRef = useRef(blogEpoch)`，以首次渲染值为基线，页面重挂载时不会误重置。
  - 载入 effect 依赖改为 `[activePost?.file, blogEpoch]`。
  - **epoch 分支必须放在 `if (!activePost) return;` 之前**；计算 `epochChanged = lastBlogEpochRef.current !== blogEpoch` 后立即更新 ref。
  - 若 `epochChanged`：
    - 跳过 localStorage 草稿恢复；
    - 删除当前 `selectedFile` 的 `postDraftKey`；
    - 若是未保存新文章，删除 `UNSAVED_NEW_POST_KEY`，`setRecoverableNewDraft(null)`；
    - 若 `!activePost`：清空 `title/desc/category/tags/cover/markdown`（含 `wysiwyg.innerHTML`），`setSelectedFile("")`；
    - 否则按 `activePost`/blog 重新载入。
  - 文件名变化但 epoch 未变：保留原有草稿恢复逻辑。
- `MomentsPage`：
  - 从 store 取 `blogEpoch`。
  - 增加 `lastEpochRef = useRef(blogEpoch)`；effect 首次运行直接 return，只有 epoch 真正变化时才 `resetComposer()`：
```tsx
const lastEpochRef = useRef(blogEpoch);
useEffect(() => {
  if (lastEpochRef.current === blogEpoch) return;
  lastEpochRef.current = blogEpoch;
  resetComposer();
}, [blogEpoch]);
```
  - 这样不会在首次挂载时删掉 `MOMENT_DRAFT_KEY` 里已保存的动态草稿。
- 不改变 `beforeunload` 和自动保存逻辑；只增加“显式重置”信号。

验证：
- 编辑文章 A → stage → 清空队列：编辑器回到 base 内容；切到 B 再切回 A，不恢复旧 localStorage 草稿。
- 编辑文章 → stage → 同步（确认丢弃）：编辑器重置；不会把旧内容重新入队。
- 动态 composer 输入文字/图片 → 清空队列：composer 重置。
- epoch 未变化时正常编辑/切换文章，草稿恢复仍工作。
- `npm run build`。

---

## 验证矩阵

| 项 | 命令/操作 | 期望 |
|---|---|---|
| Rust | `cd studio/src-tauri && cargo check` | 通过 |
| 前端 | `cd studio && npm run build` | 通过 |
| 博客 | `npx hexo generate` | 通过；image_meta 恢复 |
| HEAD 快照 | 同步期间远端新增提交 | `blog` 与 `baseSha` 同 commit，推送不覆盖 |
| 空仓库 | 指向无 commit 仓库 | 报 HEAD 404，不产生半截数据 |
| 必填 404 | 移除 site.json | 同步报错，不空回退 |
| 必填回归 | 本仓库 9 个 `_data` 都在 | 正常同步，不误报 |
| 可选 404 | 缺失 watching-drafts.json | 正常空回退 |
| 1,000 检测 | mock 999 / 1,000 项 | 999 正常；1,000 显式 Err |
| 编辑器复位 | stage → clearStaging | 编辑器回 base，草稿不复活 |
| 单条撤销 | stage 文章 → 在队列里撤销该项 | 编辑器回 base，再保存不复活 |
| 新建文章清空 | 新建 → 保存 → 清空 | 编辑器/selectedFile 清空，不弹恢复横幅 |
| 占位草稿 key | 同上后刷新 | `UNSAVED_NEW_POST_KEY` 不存在 |
| 同步复位 | stage → sync | 编辑器重置，旧内容不再入队 |
| 动态草稿存活 | 存草稿 → 切页再回动态 | 草稿仍在（首次挂载不 reset） |
| composer 复位 | 输入 → clearStaging | composer 重置 |
| 正常草稿 | epoch 不变切换文章 | 原草稿恢复逻辑仍工作 |
| 页面重挂载 | 切 Settings 再回 Posts | epoch 未变，不重置当前文章 |

## 回滚

- #3 涉及 `github.rs` 多个函数签名，若出问题优先回退 HEAD 前移和 `ref_sha` 参数。
- #1 与 #3 同函数族，可一起回退。
- #5 涉及 store/PostsPage/MomentsPage，若出问题优先回退 `blogEpoch`，保留 #3/#1/#2。
- 不提交、不推送；保留前两批和用户未提交改动。
