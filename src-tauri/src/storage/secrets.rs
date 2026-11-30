use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::error::AppResult;

struct SecretPaths {
    key_path: PathBuf,
    secrets_path: PathBuf,
}

pub struct SecretStore {
    paths: Mutex<SecretPaths>,
}

impl SecretStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self {
            paths: Mutex::new(SecretPaths {
                key_path: data_dir.join(".vault.key"),
                secrets_path: data_dir.join(".secrets.enc"),
            }),
        }
    }

    pub fn set_data_dir(&self, data_dir: PathBuf) {
        let mut guard = self.paths.lock().expect("secret mutex poisoned");
        guard.key_path = data_dir.join(".vault.key");
        guard.secrets_path = data_dir.join(".secrets.enc");
    }

    pub fn set_secret(&self, key: &str, value: &str) -> AppResult<()> {
        let guard = self.paths.lock().expect("secret mutex poisoned");
        let master_key = Self::load_or_create_master_key(&guard.key_path)?;
        let mut map = Self::read_map(&guard.secrets_path, &master_key)?;
        map.insert(key.to_string(), value.to_string());
        Self::write_map(&guard.secrets_path, &master_key, &map)
    }

    pub fn get_secret(&self, key: &str) -> AppResult<Option<String>> {
        let guard = self.paths.lock().expect("secret mutex poisoned");
        if !guard.secrets_path.exists() || !guard.key_path.exists() {
            return Ok(None);
        }
        let master_key = Self::load_or_create_master_key(&guard.key_path)?;
        let map = Self::read_map(&guard.secrets_path, &master_key)?;
        Ok(map.get(key).cloned())
    }

    pub fn delete_secret(&self, key: &str) -> AppResult<()> {
        let guard = self.paths.lock().expect("secret mutex poisoned");
        if !guard.secrets_path.exists() || !guard.key_path.exists() {
            return Ok(());
        }
        let master_key = Self::load_or_create_master_key(&guard.key_path)?;
        let mut map = Self::read_map(&guard.secrets_path, &master_key)?;
        if map.remove(key).is_some() {
            Self::write_map(&guard.secrets_path, &master_key, &map)?;
        }
        Ok(())
    }

    fn load_or_create_master_key(key_path: &Path) -> AppResult<[u8; 32]> {
        if key_path.exists() {
            let raw = std::fs::read(key_path)?;
            if raw.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&raw);
                set_private_permissions(key_path);
                return Ok(key);
            }
        }
        if let Some(parent) = key_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut key = [0u8; 32];
        key[..16].copy_from_slice(Uuid::new_v4().as_bytes());
        key[16..].copy_from_slice(Uuid::new_v4().as_bytes());
        std::fs::write(key_path, key)?;
        set_private_permissions(key_path);
        Ok(key)
    }

    fn apply_keystream(master_key: &[u8; 32], input: &[u8]) -> Vec<u8> {
        let mut output = Vec::with_capacity(input.len());
        let mut counter: u64 = 0;
        let mut offset = 0;
        while offset < input.len() {
            let mut hasher = Sha256::new();
            hasher.update(master_key);
            hasher.update(counter.to_le_bytes());
            let block = hasher.finalize();
            let take = (input.len() - offset).min(block.len());
            for i in 0..take {
                output.push(input[offset + i] ^ block[i]);
            }
            offset += take;
            counter += 1;
        }
        output
    }

    fn read_map(secrets_path: &Path, master_key: &[u8; 32]) -> AppResult<HashMap<String, String>> {
        if !secrets_path.exists() {
            return Ok(HashMap::new());
        }
        let raw = std::fs::read(secrets_path)?;
        if raw.is_empty() {
            return Ok(HashMap::new());
        }
        let cipher = match STANDARD.decode(raw) {
            Ok(bytes) => bytes,
            Err(_) => return Ok(HashMap::new()),
        };
        let plain = Self::apply_keystream(master_key, &cipher);
        match String::from_utf8(plain) {
            Ok(json_str) => Ok(serde_json::from_str(&json_str).unwrap_or_default()),
            Err(_) => Ok(HashMap::new()),
        }
    }

    fn write_map(
        secrets_path: &Path,
        master_key: &[u8; 32],
        map: &HashMap<String, String>,
    ) -> AppResult<()> {
        if let Some(parent) = secrets_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string(map)?;
        let cipher = Self::apply_keystream(master_key, json.as_bytes());
        let encoded = STANDARD.encode(cipher);
        std::fs::write(secrets_path, encoded)?;
        set_private_permissions(secrets_path);
        Ok(())
    }
}

#[cfg(unix)]
fn set_private_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
}

#[cfg(not(unix))]
fn set_private_permissions(_path: &Path) {}

pub fn mask_secret(secret: &str) -> String {
    let chars: Vec<char> = secret.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = chars.iter().take(4).collect();
    let suffix: String = chars.iter().skip(chars.len() - 4).collect();
    format!("{prefix}••••{suffix}")
}
