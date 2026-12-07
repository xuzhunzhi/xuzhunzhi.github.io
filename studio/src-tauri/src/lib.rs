#[cfg(desktop)]
use tauri::Manager;

mod github;
mod moegirl;
mod updater;
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.unminimize();
            let _ = win.show();
            let _ = win.set_focus();
        }
    }));

    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_biometric::init());

    builder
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
            updater::download_studio_update,
            moegirl::moegirl_fetch,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Straycat Studio");
}
