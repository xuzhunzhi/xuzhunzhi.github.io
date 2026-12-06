use crate::vault::VaultConfig;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, CACHE_CONTROL, USER_AGENT};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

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
) -> Result<Option<String>, String> {
    let encoded_path = repo_path
        .split('/')
        .map(|seg| urlencoding::encode(seg).into_owned())
        .collect::<Vec<_>>()
        .join("/");
    let url = format!(
        "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
        config.owner,
        config.repo,
        encoded_path,
        urlencoding::encode(&config.branch)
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

#[derive(Debug, Serialize)]
pub struct RawPostFile {
    pub name: String,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub struct PulledBlogData {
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

fn parse_json_or(opt: Option<String>, fallback: Value) -> Value {
    match opt {
        Some(s) => serde_json::from_str(s.trim_start_matches('\u{feff}')).unwrap_or(fallback),
        None => fallback,
    }
}

#[tauri::command]
pub async fn github_pull_blog(config: VaultConfig) -> Result<PulledBlogData, String> {
    let client = build_client(&config.token)?;

    let spawn_fetch = |path: &'static str| {
        let c = client.clone();
        let cfg = config.clone();
        tokio::spawn(async move { fetch_text_file(&c, &cfg, path).await })
    };

    let h_site = spawn_fetch("source/_data/site.json");
    let h_dynamics = spawn_fetch("source/_data/dynamics.json");
    let h_dynamics_drafts = spawn_fetch("source/_data/dynamics-drafts.json");
    let h_watching = spawn_fetch("source/_data/watching.json");
    let h_drafts = spawn_fetch("source/_data/watching-drafts.json");
    let h_gallery = spawn_fetch("source/_data/gallery.json");
    let h_gallery_drafts = spawn_fetch("source/_data/gallery-drafts.json");
    let h_collections = spawn_fetch("source/_data/collections.json");
    let h_pinned = spawn_fetch("source/_data/pinned.json");
    let h_friends = spawn_fetch("source/_data/friends.json");
    let h_music = spawn_fetch("source/_data/music.json");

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
    ) -> Result<Vec<RawPostFile>, String> {
        let url = format!(
            "https://api.github.com/repos/{}/{}/contents/{}?ref={}",
            config.owner,
            config.repo,
            dir,
            urlencoding::encode(&config.branch)
        );
        let mut items = Vec::new();
        let list_res = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("读取 {dir} 目录失败: {e}"))?;
        if list_res.status().is_success() {
            let arr: Vec<Value> = list_res.json().await.unwrap_or_default();
            let mut join_set = tokio::task::JoinSet::new();
            for item in arr {
                let name = item["name"].as_str().unwrap_or("").to_string();
                if !name.ends_with(".md") {
                    continue;
                }
                let c = client.clone();
                let cfg = config.clone();
                let d = dir.to_string();
                join_set.spawn(async move {
                    let path = format!("{d}/{name}");
                    match fetch_text_file(&c, &cfg, &path).await {
                        Ok(Some(content)) => Some(RawPostFile { name, content }),
                        _ => None,
                    }
                });
            }
            while let Some(res) = join_set.join_next().await {
                if let Ok(Some(post)) = res {
                    items.push(post);
                }
            }
        }
        Ok(items)
    }

    let h_posts = {
        let c = client.clone();
        let cfg = config.clone();
        tokio::spawn(async move { fetch_md_dir(&c, &cfg, "source/_posts").await })
    };
    let h_draft_posts = {
        let c = client.clone();
        let cfg = config.clone();
        tokio::spawn(async move { fetch_md_dir(&c, &cfg, "source/_drafts").await })
    };
    let posts = h_posts.await.map_err(|e| format!("任务失败: {e}"))??;
    let draft_posts = h_draft_posts
        .await
        .map_err(|e| format!("任务失败: {e}"))?
        .unwrap_or_default();

    Ok(PulledBlogData {
        site: parse_json_or(site_raw, json!({})),
        dynamics: parse_json_or(dynamics_raw, json!([])),
        dynamics_drafts: parse_json_or(dynamics_drafts_raw, json!([])),
        watching: parse_json_or(watching_raw, json!([])),
        watching_drafts: parse_json_or(drafts_raw, json!([])),
        gallery: parse_json_or(gallery_raw, json!({ "albums": [] })),
        gallery_drafts: parse_json_or(gallery_drafts_raw, json!({ "albums": [] })),
        collections: parse_json_or(collections_raw, json!([])),
        pinned: parse_json_or(pinned_raw, json!([])),
        friends: parse_json_or(friends_raw, json!([])),
        music: parse_json_or(music_raw, json!([])),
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
}

#[tauri::command]
pub async fn github_push_atomic(
    config: VaultConfig,
    message: String,
    changes: Vec<StagedChangePayload>,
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

    // 3. Create blobs & build tree entries
    let mut tree_entries = Vec::new();
    for ch in &changes {
        if ch.kind == "delete" || ch.content.is_none() {
            tree_entries.push(json!({
                "path": ch.path,
                "mode": "100644",
                "type": "blob",
                "sha": Value::Null
            }));
            continue;
        }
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
        let blob_sha = blob_json["sha"].as_str().ok_or("无法解析 blob SHA")?;
        tree_entries.push(json!({
            "path": ch.path,
            "mode": "100644",
            "type": "blob",
            "sha": blob_sha
        }));
    }

    // 4. Create new tree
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
        files_count: changes.len(),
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
