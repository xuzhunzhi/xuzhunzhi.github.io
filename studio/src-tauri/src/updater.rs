use serde::Serialize;
use std::io::Write;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Serialize)]
pub struct DownloadProgressPayload {
    pub downloaded: u64,
    pub total: u64,
    pub percent: u8,
}

#[derive(Serialize)]
pub struct UpdateDownloadResult {
    pub path: String,
    pub launched: bool,
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "straycat-studio-update.bin".to_string()
    } else {
        cleaned
    }
}

fn resolve_download_dir(app: &AppHandle) -> Result<PathBuf, String> {
    #[cfg(target_os = "android")]
    {
        let base = app
            .path()
            .app_cache_dir()
            .map_err(|e| format!("获取应用缓存目录失败: {e}"))?;
        let dir = base.join("updates");
        std::fs::create_dir_all(&dir).map_err(|e| format!("创建更新目录失败: {e}"))?;
        Ok(dir)
    }

    #[cfg(not(target_os = "android"))]
    {
        let base = app
            .path()
            .temp_dir()
            .unwrap_or_else(|_| std::env::temp_dir());
        let dir = base.join("StraycatStudioUpdates");
        std::fs::create_dir_all(&dir).map_err(|e| format!("创建临时下载目录失败: {e}"))?;
        Ok(dir)
    }
}

#[tauri::command]
pub async fn download_studio_update(
    app: AppHandle,
    url: String,
    filename: String,
) -> Result<UpdateDownloadResult, String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("仅允许从 HTTPS 链接下载更新".to_string());
    }

    let client = reqwest::Client::builder()
        .user_agent("StraycatStudio/1.1")
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("初始化下载客户端失败: {e}"))?;

    let mut res = client
        .get(trimmed)
        .send()
        .await
        .map_err(|e| format!("下载连接失败: {e}"))?;

    if !res.status().is_success() {
        return Err(format!("下载失败 (HTTP {})", res.status().as_u16()));
    }

    let total = res.content_length().unwrap_or(0);
    let safe_name = sanitize_filename(&filename);
    let dir = resolve_download_dir(&app)?;
    let dest = dir.join(&safe_name);
    let tmp_dest = dir.join(format!("{safe_name}.part"));

    let mut file =
        std::fs::File::create(&tmp_dest).map_err(|e| format!("创建本地安装包失败: {e}"))?;

    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    let _ = app.emit(
        "update-download-progress",
        DownloadProgressPayload {
            downloaded: 0,
            total,
            percent: 0,
        },
    );

    while let Some(chunk) = res
        .chunk()
        .await
        .map_err(|e| format!("读取安装包数据流失败: {e}"))?
    {
        file.write_all(&chunk)
            .map_err(|e| format!("写入安装包失败: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed() >= Duration::from_millis(120) {
            let percent = if total > 0 {
                ((downloaded.saturating_mul(100)) / total).min(100) as u8
            } else {
                0
            };
            let _ = app.emit(
                "update-download-progress",
                DownloadProgressPayload {
                    downloaded,
                    total,
                    percent,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush().map_err(|e| format!("刷新文件缓冲失败: {e}"))?;
    drop(file);

    if dest.exists() {
        let _ = std::fs::remove_file(&dest);
    }
    std::fs::rename(&tmp_dest, &dest).map_err(|e| format!("保存安装包失败: {e}"))?;

    let _ = app.emit(
        "update-download-progress",
        DownloadProgressPayload {
            downloaded,
            total: if total > 0 { total } else { downloaded },
            percent: 100,
        },
    );

    let path_str = dest.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("msiexec")
            .args(["/i", &path_str])
            .spawn()
            .map_err(|e| format!("启动 Windows 安装向导失败: {e}"))?;
        return Ok(UpdateDownloadResult {
            path: path_str,
            launched: true,
        });
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(UpdateDownloadResult {
            path: path_str,
            launched: false,
        })
    }
}
