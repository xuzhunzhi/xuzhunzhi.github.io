mod github;
mod moegirl;
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            vault::vault_load,
            vault::vault_save,
            vault::vault_clear,
            github::github_verify_repo,
            github::github_pull_blog,
            github::github_push_atomic,
            github::github_latest_deploy,
            github::github_latest_release,
            moegirl::moegirl_fetch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Straycat Studio");
}
