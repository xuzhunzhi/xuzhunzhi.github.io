use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[cfg(target_os = "windows")]
use keyring::Entry;
#[cfg(not(target_os = "windows"))]
use tauri::Manager;

#[cfg(target_os = "windows")]
const SERVICE_NAME: &str = "com.straycat.studio";
#[cfg(target_os = "windows")]
const ACCOUNT_NAME: &str = "github-vault";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultConfig {
    pub token: String,
    pub owner: String,
    pub repo: String,
    pub branch: String,
}

#[cfg(not(target_os = "windows"))]
fn vault_file_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用私有目录: {e}"))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建私有目录失败: {e}"))?;
    Ok(dir.join("vault.json"))
}

#[tauri::command]
pub fn vault_load(_app: AppHandle) -> Result<Option<VaultConfig>, String> {
    #[cfg(target_os = "windows")]
    {
        let entry = Entry::new(SERVICE_NAME, ACCOUNT_NAME).map_err(|e| e.to_string())?;
        match entry.get_password() {
            Ok(raw) => {
                let cfg: VaultConfig = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
                Ok(Some(cfg))
            }
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("读取系统凭证失败: {e}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let path = vault_file_path(&_app)?;
        if !path.exists() {
            return Ok(None);
        }
        let raw = std::fs::read_to_string(&path).map_err(|e| format!("读取凭证失败: {e}"))?;
        let cfg: VaultConfig = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        Ok(Some(cfg))
    }
}

#[tauri::command]
pub fn vault_save(_app: AppHandle, config: VaultConfig) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let entry = Entry::new(SERVICE_NAME, ACCOUNT_NAME).map_err(|e| e.to_string())?;
        let raw = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        entry
            .set_password(&raw)
            .map_err(|e| format!("写入系统凭证失败: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let path = vault_file_path(&_app)?;
        let raw = serde_json::to_string(&config).map_err(|e| e.to_string())?;
        std::fs::write(&path, raw).map_err(|e| format!("写入凭证失败: {e}"))?;
        Ok(())
    }
}

#[tauri::command]
pub fn vault_clear(_app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let entry = Entry::new(SERVICE_NAME, ACCOUNT_NAME).map_err(|e| e.to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("清除系统凭证失败: {e}")),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let path = vault_file_path(&_app)?;
        if path.exists() {
            std::fs::remove_file(&path).map_err(|e| format!("清除凭证失败: {e}"))?;
        }
        Ok(())
    }
}
