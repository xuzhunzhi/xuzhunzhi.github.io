use crate::vault::VaultConfig;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CACHE_CONTROL, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use futures::stream::{self, StreamExt, TryStreamExt};

use std::error::Error as _;

fn format_reqwest_err(e: &reqwest::Error) -> String {
    let mut parts = vec![e.to_string()];
    let mut cur = e.source();
    while let Some(src) = cur {
        parts.push(src.to_string());
        cur = src.source();
    }
    parts.join(" -> ")
}

fn build_client(token: &str) -> Result<reqwest::Client, String> {
    let mut headers = HeaderMap::new();
    headers.insert(USER_AGENT, HeaderValue::from_static("StraycatStudio/1.0"));
    headers.insert(
        ACCEPT,
        HeaderValue::from_static("application/vnd.github+json"),
    );
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    let auth_val = HeaderValue::from_str(&format!("Bearer {}", token.trim()))
        .map_err(|e| format!("无效 Token 格式: {e}"))?;
    headers.insert(AUTHORIZATION, auth_val);

    reqwest::Client::builder()
        .default_headers(headers)
        .timeout(std::time::Duration::from_secs(25))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))
}

fn encode_path_segments(path: &str) -> String {
    path.split('/')
        .map(|seg| urlencoding::encode(seg).into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

// GitHub Contents API 对 1–100MB 文件返回 403，body 含 "too_large" 或 "1 MB"
fn is_too_large(status: u16, body: &str) -> bool {
    status == 403 && (body.contains("too_large") || body.contains("1 MB"))
}

#[derive(Debug, Serialize)]
pub struct RepoInfo {
    pub full_name: String,
    pub default_branch: String,
    pub private: bool,
}

#[tauri::command]
pub async fn github_verify_repo(config: VaultConfig) -> Result<RepoInfo, String> {
    let client = build_client(&config.token)?;
    let url = format!("https://api.github.com/repos/{}/{}", config.owner, config.repo);
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("网络请求失败: {}", format_reqwest_err(&e)))?;

    if !res.status().is_success() {
        let code = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("GitHub 校验失败 ({code}): {body}"));
    }

    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    Ok(RepoInfo {
        full_name: val["full_name"].as_str().unwrap_or_default().to_string(),
        default_branch: val["default_branch"]
            .as_str()
            .unwrap_or("main")
            .to_string(),
        private: val["private"].as_bool().unwrap_or(false),
    })
}

async fn fetch_text_file(
    client: &reqwest::Client,
    config: &VaultConfig,
    repo_path: &str,
    ref_sha: &str,
) -> Result<Option<String>, String> {
    let encoded_path = encode_path_segments(repo_path);
    let url = format!(
        "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
        config.owner,
        config.repo,
        encoded_path,
        urlencoding::encode(ref_sha)
    );
    let mut last_err = String::new();
    let mut res_opt = None;
    for _ in 0..2 {
        match client.get(&url).send().await {
            Ok(r) => {
                res_opt = Some(r);
                break;
            }
            Err(e) => {
                last_err = format_reqwest_err(&e);
            }
        }
    }
    let res = res_opt.ok_or_else(|| format!("读取 {repo_path} 失败: {last_err}"))?;

    if res.status().as_u16() == 404 {
        return Ok(None);
    }
    if !res.status().is_success() {
        let code = res.status();
        let body = res.text().await.unwrap_or_default();
        if is_too_large(code.as_u16(), &body) {
            // >1MB：Contents API 默认媒体类型拒绝，改用 raw 媒体类型再取一次
            let raw_res = client
                .get(&url)
                .header(ACCEPT, "application/vnd.github.raw+json")
                .send()
                .await
                .map_err(|e| format!("读取 {repo_path} (raw) 失败: {}", format_reqwest_err(&e)))?;
            if !raw_res.status().is_success() {
                let rcode = raw_res.status();
                let rbody = raw_res.text().await.unwrap_or_default();
                return Err(format!("读取 {repo_path} (raw) 返回 {rcode}: {rbody}"));
            }
            let text = raw_res
                .text()
                .await
                .map_err(|e| format!("读取 {repo_path} (raw) 失败: {e}"))?;
            return Ok(Some(text.trim_start_matches('\u{feff}').to_string()));
        }
        return Err(format!("读取 {repo_path} 返回 {code}"));
    }
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    let b64 = val["content"].as_str().unwrap_or("").replace('\n', "");
    let bytes = B64
        .decode(b64)
        .map_err(|e| format!("解码 {repo_path} 失败: {e}"))?;
    let text = String::from_utf8(bytes)
        .map_err(|e| format!("UTF-8 解码 {repo_path} 失败: {e}"))?
        .trim_start_matches('\u{feff}')
        .to_string();
    Ok(Some(text))
}

/// 判断远端路径是否存在（用于 tree 被截断时逐个探测）。
/// 403 + too_large 说明文件存在但 >1MB，不能当作不存在。
async fn path_exists(
    client: &reqwest::Client,
    config: &VaultConfig,
    repo_path: &str,
) -> Result<bool, String> {
    let encoded_path = encode_path_segments(repo_path);
    let encoded_branch = encode_path_segments(&config.branch);
    let url = format!(
        "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
        config.owner, config.repo, encoded_path, encoded_branch
    );
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("校验远端路径 {repo_path} 失败: {}", format_reqwest_err(&e)))?;
    let status = res.status();
    if status.as_u16() == 404 {
        return Ok(false);
    }
    if status.is_success() {
        return Ok(true);
    }
    let code = status.as_u16();
    let body = res.text().await.unwrap_or_default();
    if is_too_large(code, &body) {
        return Ok(true);
    }
    Err(format!("校验远端路径 {repo_path} 返回 {status}: {body}"))
}

/// 读取分支 HEAD；空仓库（404）或失权会返回可读错误。
async fn fetch_head_sha(client: &reqwest::Client, config: &VaultConfig) -> Result<String, String> {
    let encoded_branch = encode_path_segments(&config.branch);
    let ref_url = format!(
        "https://api.github.com/repos/{}/{}/git/ref/heads/{encoded_branch}",
        config.owner, config.repo
    );
    let ref_res = client
        .get(&ref_url)
        .send()
        .await
        .map_err(|e| format!("获取分支 HEAD 失败: {}", format_reqwest_err(&e)))?;
    if !ref_res.status().is_success() {
        let code = ref_res.status();
        let err_txt = ref_res.text().await.unwrap_or_default();
        return Err(format!("获取分支 HEAD 返回 ({code}): {err_txt}"));
    }
    let ref_json: Value = ref_res.json().await.map_err(|e| e.to_string())?;
    Ok(ref_json["object"]["sha"]
        .as_str()
        .ok_or("无法解析 HEAD SHA")?
        .to_string())
}

#[derive(Debug, Serialize)]
pub struct RawPostFile {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub struct PulledBlogData {
    pub head_sha: String,
    pub site: Value,
    pub dynamics: Value,
    pub dynamics_drafts: Value,
    pub watching: Value,
    pub watching_drafts: Value,
    pub gallery: Value,
    pub gallery_drafts: Value,
    pub collections: Value,
    pub pinned: Value,
    pub friends: Value,
    pub music: Value,
    pub posts: Vec<RawPostFile>,
    pub draft_posts: Vec<RawPostFile>,
}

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

#[tauri::command]
pub async fn github_pull_blog(config: VaultConfig) -> Result<PulledBlogData, String> {
    let client = build_client(&config.token)?;
    // 先取 HEAD，后续所有内容请求都用同一个 ref_sha，保证 blog 与 baseSha 同快照
    let head_sha = fetch_head_sha(&client, &config).await?;

    let spawn_fetch = |path: &'static str, sha: String| {
        let c = client.clone();
        let cfg = config.clone();
        tokio::spawn(async move { fetch_text_file(&c, &cfg, path, &sha).await })
    };

    let h_site = spawn_fetch("source/_data/site.json", head_sha.clone());
    let h_dynamics = spawn_fetch("source/_data/dynamics.json", head_sha.clone());
    let h_dynamics_drafts = spawn_fetch("source/_data/dynamics-drafts.json", head_sha.clone());
    let h_watching = spawn_fetch("source/_data/watching.json", head_sha.clone());
    let h_drafts = spawn_fetch("source/_data/watching-drafts.json", head_sha.clone());
    let h_gallery = spawn_fetch("source/_data/gallery.json", head_sha.clone());
    let h_gallery_drafts = spawn_fetch("source/_data/gallery-drafts.json", head_sha.clone());
    let h_collections = spawn_fetch("source/_data/collections.json", head_sha.clone());
    let h_pinned = spawn_fetch("source/_data/pinned.json", head_sha.clone());
    let h_friends = spawn_fetch("source/_data/friends.json", head_sha.clone());
    let h_music = spawn_fetch("source/_data/music.json", head_sha.clone());

    let site_raw = h_site.await.map_err(|e| format!("任务失败: {e}"))??;
    let dynamics_raw = h_dynamics.await.map_err(|e| format!("任务失败: {e}"))??;
    let dynamics_drafts_raw = h_dynamics_drafts.await.map_err(|e| format!("任务失败: {e}"))??;
    let watching_raw = h_watching.await.map_err(|e| format!("任务失败: {e}"))??;
    let drafts_raw = h_drafts.await.map_err(|e| format!("任务失败: {e}"))??;
    let gallery_raw = h_gallery.await.map_err(|e| format!("任务失败: {e}"))??;
    let gallery_drafts_raw = h_gallery_drafts.await.map_err(|e| format!("任务失败: {e}"))??;
    let collections_raw = h_collections.await.map_err(|e| format!("任务失败: {e}"))??;
    let pinned_raw = h_pinned.await.map_err(|e| format!("任务失败: {e}"))??;
    let friends_raw = h_friends.await.map_err(|e| format!("任务失败: {e}"))??;
    let music_raw = h_music.await.map_err(|e| format!("任务失败: {e}"))??;

    // Helper to list a markdown directory (source/_posts or source/_drafts)
    async fn fetch_md_dir(
        client: &reqwest::Client,
        config: &VaultConfig,
        dir: &str,
        ref_sha: &str,
    ) -> Result<Vec<RawPostFile>, String> {
        let url = format!(
            "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
            config.owner,
            config.repo,
            dir,
            urlencoding::encode(ref_sha)
        );
        let list_res = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("读取 {dir} 目录失败: {}", format_reqwest_err(&e)))?;
        let status = list_res.status();
        // 404：_drafts 等目录可能本就不存在，视为空
        if status.as_u16() == 404 {
            return Ok(Vec::new());
        }
        if status.as_u16() == 403 || status.as_u16() == 429 {
            return Err(format!(
                "GitHub 限流/权限不足（{status}），请稍后重试"
            ));
        }
        if !status.is_success() {
            let body = list_res.text().await.unwrap_or_default();
            return Err(format!("读取 {dir} 目录返回 {status}: {body}"));
        }
        let arr: Vec<Value> = list_res
            .json()
            .await
            .map_err(|e| format!("解析 {dir} 目录列表失败: {e}"))?;

        // Contents API 目录最多返回 1,000 项且不分页；达到上限时显式报错，避免静默漏文章
        if arr.len() >= 1000 {
            return Err(format!(
                "目录 {dir} 共 {n} 项，已达 GitHub Contents API 的 1000 项上限；请拆分目录或改用 Git Trees API",
                n = arr.len()
            ));
        }

        let names: Vec<String> = arr
            .iter()
            .filter_map(|item| {
                let name = item["name"].as_str().unwrap_or("");
                if name.ends_with(".md") {
                    Some(name.to_string())
                } else {
                    None
                }
            })
            .collect();

        // 有上限并发：避免大仓库/限流时一次性打满
        let results: Vec<(String, Result<Option<String>, String>)> = stream::iter(names)
            .map(|name| {
                let c = client.clone();
                let cfg = config.clone();
                let d = dir.to_string();
                let sha = ref_sha.to_string();
                async move {
                    let path = format!("{d}/{name}");
                    let r = fetch_text_file(&c, &cfg, &path, &sha).await;
                    (path, r)
                }
            })
            .buffer_unordered(4)
            .collect()
            .await;

        let mut items = Vec::new();
        let mut failed: Vec<String> = Vec::new();
        for (path, r) in results {
            match r {
                Ok(Some(content)) => {
                    let name = path.rsplit('/').next().unwrap_or(&path).to_string();
                    items.push(RawPostFile { name, content });
                }
                // 列目录中出现的文件返回 404 视为失败（目录里刚被同时删除等异常情况）
                Ok(None) => failed.push(path),
                Err(e) => failed.push(format!("{path} ({e})")),
            }
        }
        if !failed.is_empty() {
            return Err(format!("以下文章拉取失败: {}", failed.join(", ")));
        }
        Ok(items)
    }

    let h_posts = {
        let c = client.clone();
        let cfg = config.clone();
        let sha = head_sha.clone();
        tokio::spawn(async move { fetch_md_dir(&c, &cfg, "source/_posts", &sha).await })
    };
    let h_draft_posts = {
        let c = client.clone();
        let cfg = config.clone();
        let sha = head_sha.clone();
        tokio::spawn(async move { fetch_md_dir(&c, &cfg, "source/_drafts", &sha).await })
    };
    let posts = h_posts.await.map_err(|e| format!("任务失败: {e}"))??;
    let draft_posts = h_draft_posts.await.map_err(|e| format!("任务失败: {e}"))??;

    Ok(PulledBlogData {
        head_sha,
        site: parse_json_or(site_raw, json!({}), "site.json", true)?,
        dynamics: parse_json_or(dynamics_raw, json!([]), "dynamics.json", true)?,
        dynamics_drafts: parse_json_or(dynamics_drafts_raw, json!([]), "dynamics-drafts.json", false)?,
        watching: parse_json_or(watching_raw, json!([]), "watching.json", true)?,
        watching_drafts: parse_json_or(drafts_raw, json!([]), "watching-drafts.json", false)?,
        gallery: parse_json_or(gallery_raw, json!({ "albums": [] }), "gallery.json", true)?,
        gallery_drafts: parse_json_or(gallery_drafts_raw, json!({ "albums": [] }), "gallery-drafts.json", false)?,
        collections: parse_json_or(collections_raw, json!([]), "collections.json", true)?,
        pinned: parse_json_or(pinned_raw, json!([]), "pinned.json", true)?,
        friends: parse_json_or(friends_raw, json!([]), "friends.json", true)?,
        music: parse_json_or(music_raw, json!([]), "music.json", true)?,
        posts,
        draft_posts,
    })
}

#[derive(Debug, Deserialize)]
pub struct StagedChangePayload {
    pub path: String,
    pub kind: String, // "text" | "binary" | "delete"
    pub content: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PushResult {
    pub commit_sha: String,
    pub files_count: usize,
    pub noop: bool,
}

#[tauri::command]
pub async fn github_push_atomic(
    config: VaultConfig,
    message: String,
    changes: Vec<StagedChangePayload>,
    expected_head_sha: Option<String>,
) -> Result<PushResult, String> {
    if changes.is_empty() {
        return Err("待推送队列为空".to_string());
    }
    let client = build_client(&config.token)?;
    let base = format!("https://api.github.com/repos/{}/{}", config.owner, config.repo);

    // 1. Get branch HEAD commit SHA
    let encoded_branch = config
        .branch
        .split('/')
        .map(|seg| urlencoding::encode(seg).into_owned())
        .collect::<Vec<_>>()
        .join("/");
    let get_ref_url = format!("{base}/git/ref/heads/{encoded_branch}");
    let patch_ref_url = format!("{base}/git/refs/heads/{encoded_branch}");
    let ref_res = client
        .get(&get_ref_url)
        .send()
        .await
        .map_err(|e| format!("获取分支 HEAD 失败: {}", format_reqwest_err(&e)))?;
    if !ref_res.status().is_success() {
        let code = ref_res.status();
        let err_txt = ref_res.text().await.unwrap_or_default();
        return Err(format!("获取分支 HEAD 返回 ({code}): {err_txt}"));
    }
    let ref_json: Value = ref_res.json().await.map_err(|e| e.to_string())?;
    let head_sha = ref_json["object"]["sha"]
        .as_str()
        .ok_or("无法解析 HEAD SHA")?
        .to_string();

    // 乐观并发守卫：调用方同步时记录的 HEAD 与当前不一致则拒绝推送
    if let Some(expected) = expected_head_sha {
        if !expected.is_empty() && expected != head_sha {
            return Err("远端已更新，请先同步后再推送".to_string());
        }
    }

    // 2. Get base tree SHA
    let commit_url = format!("{base}/git/commits/{head_sha}");
    let commit_res = client
        .get(&commit_url)
        .send()
        .await
        .map_err(|e| format!("获取基准 Commit 失败: {}", format_reqwest_err(&e)))?;
    if !commit_res.status().is_success() {
        let code = commit_res.status();
        let err_txt = commit_res.text().await.unwrap_or_default();
        return Err(format!("获取基准 Commit 返回 ({code}): {err_txt}"));
    }
    let commit_json: Value = commit_res.json().await.map_err(|e| e.to_string())?;
    let base_tree_sha = commit_json["tree"]["sha"]
        .as_str()
        .ok_or("无法解析 base tree SHA")?
        .to_string();

    // 2.5 If there are deletions, verify which paths actually exist in remote base_tree
    // (GitHub Git Trees API returns 422 GitRPC::BadObjectState when deleting a non-existent path)
    let has_deletes = changes
        .iter()
        .any(|c| c.kind == "delete" || c.content.is_none());
    let mut remote_paths: Option<std::collections::HashSet<String>> = None;
    let mut tree_truncated = false;
    let mut tree_fetch_failed = false;
    if has_deletes {
        match client
            .get(format!("{base}/git/trees/{base_tree_sha}?recursive=1"))
            .send()
            .await
        {
            Ok(rt_res) if rt_res.status().is_success() => match rt_res.json::<Value>().await {
                Ok(rt_json) => match rt_json["tree"].as_array() {
                    Some(arr) => {
                        tree_truncated = rt_json["truncated"].as_bool().unwrap_or(false);
                        let set: std::collections::HashSet<String> = arr
                            .iter()
                            .filter_map(|item| item["path"].as_str().map(|s| s.to_string()))
                            .collect();
                        remote_paths = Some(set);
                    }
                    None => tree_fetch_failed = true,
                },
                Err(_) => tree_fetch_failed = true,
            },
            _ => tree_fetch_failed = true,
        }
    }

    // 3. 分区：删除项无需网络；其余项有上限并发上传 blob
    // 沿用现有删除谓词（kind == "delete" 或 content 为 None），不能只看 kind === "delete"
    let is_delete = |ch: &StagedChangePayload| ch.kind == "delete" || ch.content.is_none();
    let (delete_changes, blob_changes): (Vec<StagedChangePayload>, Vec<StagedChangePayload>) =
        changes.into_iter().partition(is_delete);

    // 删除项先按远端实际存在的路径过滤，再直接生成 tree entry（无需网络）
    if tree_fetch_failed {
        return Err("无法校验远端路径，已中止删除".to_string());
    }
    let mut tree_entries = Vec::new();
    for ch in delete_changes {
        if tree_truncated {
            // tree 被截断：集合不可信，逐路径探测（含 >1MB 的 403 too_large 视为存在）
            if !path_exists(&client, &config, &ch.path).await? {
                continue;
            }
        } else if let Some(ref set) = remote_paths {
            if !set.contains(&ch.path) {
                // 远端不存在的路径（如新建后又删除/移动）：安全跳过
                continue;
            }
        }
        tree_entries.push(json!({
            "path": ch.path,
            "mode": "100644",
            "type": "blob",
            "sha": Value::Null
        }));
    }

    const BLOB_CONCURRENCY: usize = 4;
    let blob_entries: Vec<(usize, Value)> = stream::iter(blob_changes.into_iter().enumerate())
        .map(|(index, ch)| {
            let client = client.clone();
            let base = base.clone();
            async move {
                let raw_content = ch.content.as_deref().unwrap_or("");
                let (blob_content, encoding) = if ch.kind == "binary" {
                    let stripped = raw_content
                        .split_once(',')
                        .map(|(_, b)| b)
                        .unwrap_or(raw_content);
                    (stripped.to_string(), "base64")
                } else {
                    (raw_content.to_string(), "utf-8")
                };

                let blob_res = client
                    .post(format!("{base}/git/blobs"))
                    .json(&json!({
                        "content": blob_content,
                        "encoding": encoding
                    }))
                    .send()
                    .await
                    .map_err(|e| format!("上传 blob {} 失败: {e}", ch.path))?;
                if !blob_res.status().is_success() {
                    let code = blob_res.status();
                    let err_txt = blob_res.text().await.unwrap_or_default();
                    return Err(format!("上传 {} 失败 ({code}): {err_txt}", ch.path));
                }
                let blob_json: Value = blob_res.json().await.map_err(|e| e.to_string())?;
                let blob_sha = blob_json["sha"]
                    .as_str()
                    .ok_or_else(|| "无法解析 blob SHA".to_string())?;
                let entry = json!({
                    "path": ch.path,
                    "mode": "100644",
                    "type": "blob",
                    "sha": blob_sha
                });
                Ok((index, entry))
            }
        })
        .buffer_unordered(BLOB_CONCURRENCY)
        .try_collect::<Vec<_>>()
        .await?;

    // 并发完成顺序不定，按原 index 排序后再与删除项合并
    let mut blob_entries = blob_entries;
    blob_entries.sort_by_key(|(index, _)| *index);
    tree_entries.extend(blob_entries.into_iter().map(|(_, entry)| entry));

    if tree_entries.is_empty() {
        return Ok(PushResult {
            commit_sha: head_sha,
            files_count: 0,
            noop: true,
        });
    }

    // 4. Create new tree
    let files_count = tree_entries.len();
    let tree_res = client
        .post(format!("{base}/git/trees"))
        .json(&json!({
            "base_tree": base_tree_sha,
            "tree": tree_entries
        }))
        .send()
        .await
        .map_err(|e| format!("创建 Git Tree 失败: {e}"))?;
    if !tree_res.status().is_success() {
        let code = tree_res.status();
        let err_txt = tree_res.text().await.unwrap_or_default();
        return Err(format!("创建 Git Tree 失败 ({code}): {err_txt}"));
    }
    let tree_json: Value = tree_res.json().await.map_err(|e| e.to_string())?;
    let new_tree_sha = tree_json["sha"].as_str().ok_or("无法解析新 Tree SHA")?;

    // 5. Create commit
    let new_commit_res = client
        .post(format!("{base}/git/commits"))
        .json(&json!({
            "message": message,
            "tree": new_tree_sha,
            "parents": [head_sha]
        }))
        .send()
        .await
        .map_err(|e| format!("创建 Commit 失败: {e}"))?;
    if !new_commit_res.status().is_success() {
        let code = new_commit_res.status();
        let err_txt = new_commit_res.text().await.unwrap_or_default();
        return Err(format!("创建 Commit 失败 ({code}): {err_txt}"));
    }
    let new_commit_json: Value = new_commit_res.json().await.map_err(|e| e.to_string())?;
    let new_commit_sha = new_commit_json["sha"]
        .as_str()
        .ok_or("无法解析新 Commit SHA")?
        .to_string();

    // 6. Fast-forward branch ref (GitHub REST API requires plural /git/refs/ for PATCH)
    let patch_res = client
        .patch(&patch_ref_url)
        .json(&json!({
            "sha": new_commit_sha,
            "force": false
        }))
        .send()
        .await
        .map_err(|e| format!("更新分支引用失败: {}", format_reqwest_err(&e)))?;
    if !patch_res.status().is_success() {
        let code = patch_res.status();
        let err_txt = patch_res.text().await.unwrap_or_default();
        return Err(format!("更新分支失败 ({code}): {err_txt}"));
    }

    Ok(PushResult {
        commit_sha: new_commit_sha,
        files_count,
        noop: false,
    })
}

#[derive(Debug, Serialize)]
pub struct DeployRunStatus {
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
    pub head_sha: String,
}

#[tauri::command]
pub async fn github_latest_deploy(config: VaultConfig) -> Result<Option<DeployRunStatus>, String> {
    let client = build_client(&config.token)?;
    let url = format!(
        "https://api.github.com/repos/{}/{}/actions/workflows/hexo-deploy.yml/runs?per_page=1",
        config.owner, config.repo
    );
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("查询部署状态失败: {}", format_reqwest_err(&e)))?;
    if !res.status().is_success() {
        return Ok(None);
    }
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    let run = match val["workflow_runs"].as_array().and_then(|arr| arr.first()) {
        Some(r) => r,
        None => return Ok(None),
    };
    Ok(Some(DeployRunStatus {
        status: run["status"].as_str().unwrap_or("queued").to_string(),
        conclusion: run["conclusion"].as_str().map(|s| s.to_string()),
        html_url: run["html_url"].as_str().unwrap_or_default().to_string(),
        head_sha: run["head_sha"].as_str().unwrap_or_default().to_string(),
    }))
}

#[derive(Debug, Serialize)]
pub struct StudioReleaseInfo {
    pub tag_name: String,
    pub name: String,
    pub html_url: String,
    pub published_at: String,
    pub apk_url: Option<String>,
    pub apk_name: Option<String>,
    pub msi_url: Option<String>,
    pub msi_name: Option<String>,
}

#[tauri::command]
pub async fn github_latest_release(config: VaultConfig) -> Result<Option<StudioReleaseInfo>, String> {
    let client = build_client(&config.token)?;
    let url = format!(
        "https://api.github.com/repos/{}/{}/releases/latest",
        config.owner, config.repo
    );
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("检查更新失败: {}", format_reqwest_err(&e)))?;
    if res.status().as_u16() == 404 {
        return Ok(None);
    }
    if !res.status().is_success() {
        let code = res.status();
        let err_txt = res.text().await.unwrap_or_default();
        return Err(format!("检查更新返回 ({code}): {err_txt}"));
    }
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    let mut apk_url = None;
    let mut apk_name = None;
    let mut msi_url = None;
    let mut msi_name = None;
    if let Some(assets) = val["assets"].as_array() {
        for a in assets {
            let name = a["name"].as_str().unwrap_or_default();
            let dl = a["browser_download_url"].as_str().unwrap_or_default();
            if name.ends_with(".apk") && apk_url.is_none() {
                apk_name = Some(name.to_string());
                apk_url = Some(dl.to_string());
            } else if name.ends_with(".msi") && msi_url.is_none() {
                msi_name = Some(name.to_string());
                msi_url = Some(dl.to_string());
            }
        }
    }
    Ok(Some(StudioReleaseInfo {
        tag_name: val["tag_name"].as_str().unwrap_or_default().to_string(),
        name: val["name"].as_str().unwrap_or_default().to_string(),
        html_url: val["html_url"].as_str().unwrap_or_default().to_string(),
        published_at: val["published_at"].as_str().unwrap_or_default().to_string(),
        apk_url,
        apk_name,
        msi_url,
        msi_name,
    }))
}
