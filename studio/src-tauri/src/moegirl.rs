use reqwest::header::{HeaderMap, HeaderValue, USER_AGENT};
use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Serialize)]
pub struct MoegirlResult {
    pub found: bool,
    pub title: String,
    pub page_url: String,
    pub search_url: String,
    pub cover: String,
    pub total_episodes: String,
    pub extract: String,
}

fn extract_episodes(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    for i in 0..chars.len() {
        if chars[i] == '话' || chars[i] == '集' {
            let mut j = i;
            let mut digits = String::new();
            while j > 0 {
                j -= 1;
                if chars[j].is_ascii_digit() {
                    digits.insert(0, chars[j]);
                } else if !chars[j].is_whitespace() {
                    break;
                }
            }
            if !digits.is_empty() && digits.len() <= 3 {
                return digits;
            }
        }
    }
    String::new()
}

async fn query_by_title(client: &reqwest::Client, title: &str) -> Result<Option<Value>, String> {
    let url = format!(
        "https://zh.moegirl.org.cn/api.php?action=query&format=json&prop=pageimages|extracts&piprop=original|thumbnail&pithumbsize=600&exintro=1&explaintext=1&redirects=1&titles={}",
        urlencoding::encode(title)
    );
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("请求萌娘百科失败: {e}"))?;
    let val: Value = res.json().await.map_err(|e| e.to_string())?;
    let pages = val["query"]["pages"].as_object();
    if let Some(map) = pages {
        if let Some((_, page)) = map.iter().next() {
            if page.get("missing").is_none() {
                return Ok(Some(page.clone()));
            }
        }
    }
    Ok(None)
}

#[tauri::command]
pub async fn moegirl_fetch(query: String) -> Result<MoegirlResult, String> {
    let q = query.trim().to_string();
    if q.is_empty() {
        return Err("请输入番剧名称或萌娘百科链接".to_string());
    }
    let search_url = format!(
        "https://zh.moegirl.org.cn/index.php?search={}",
        urlencoding::encode(&q)
    );

    let mut headers = HeaderMap::new();
    headers.insert(USER_AGENT, HeaderValue::from_static("StraycatStudio/1.0"));
    let client = reqwest::Client::builder()
        .default_headers(headers)
        .build()
        .map_err(|e| e.to_string())?;

    let mut page_opt = query_by_title(&client, &q).await?;
    if page_opt.is_none() {
        let s_url = format!(
            "https://zh.moegirl.org.cn/api.php?action=query&format=json&list=search&srlimit=1&srsearch={}",
            urlencoding::encode(&q)
        );
        if let Ok(res) = client.get(&s_url).send().await {
            if let Ok(val) = res.json::<Value>().await {
                if let Some(hit_title) = val["query"]["search"][0]["title"].as_str() {
                    page_opt = query_by_title(&client, hit_title).await?;
                }
            }
        }
    }

    if let Some(page) = page_opt {
        let found_title = page["title"].as_str().unwrap_or(&q).to_string();
        let page_url = format!(
            "https://zh.moegirl.org.cn/{}",
            urlencoding::encode(&found_title.replace(' ', "_"))
        );
        let cover = page["original"]["source"]
            .as_str()
            .or_else(|| page["thumbnail"]["source"].as_str())
            .unwrap_or("")
            .to_string();
        let extract = page["extract"].as_str().unwrap_or("").to_string();
        let total_episodes = extract_episodes(&extract);

        Ok(MoegirlResult {
            found: true,
            title: found_title,
            page_url,
            search_url,
            cover,
            total_episodes,
            extract,
        })
    } else {
        Ok(MoegirlResult {
            found: false,
            title: q,
            page_url: String::new(),
            search_url,
            cover: String::new(),
            total_episodes: String::new(),
            extract: String::new(),
        })
    }
}
