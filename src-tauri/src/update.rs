//! Looks for a newer release on GitHub. It only goes online when the user asks.

use semver::Version;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use ureq::Agent;

const LATEST: &str = "https://api.github.com/repos/Abudora-0/Jhalak/releases/latest";
const OFFLINE: &str = "Could not reach GitHub. Check your internet connection.";

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
    digest: Option<String>,
    size: u64,
}

/// An installer that runs once Jhalak has closed.
#[derive(Default)]
pub struct Pending(Mutex<Option<PathBuf>>);

fn agent() -> Agent {
    Agent::config_builder()
        // Windows' own TLS and certificates
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .user_agent("Jhalak")
        .build()
        .into()
}

/// The installer of the release, if the release is newer than `current`.
fn newer(release: Release, current: &Version) -> Option<(Version, Asset)> {
    let version = Version::parse(release.tag_name.trim_start_matches('v')).ok()?;
    let setup = release.assets.into_iter().find(|a| a.name.ends_with("_x64-setup.exe"))?;
    (version > *current).then_some((version, setup))
}

fn latest(app: &AppHandle) -> Result<Option<(Version, Asset)>, String> {
    let mut reply = agent().get(LATEST).call().map_err(|_| OFFLINE)?;
    let release = reply.body_mut().read_json().map_err(|_| OFFLINE)?;
    Ok(newer(release, &app.package_info().version))
}

/// Saves the installer, and keeps it only if it matches the fingerprint GitHub publishes.
fn download(setup: &Asset, to: &Path, progress: &Channel<u64>) -> Result<(), String> {
    let expected = setup.digest.as_deref().and_then(|d| d.strip_prefix("sha256:"));
    let expected = expected.ok_or("This release cannot be checked. Download it from the website.")?;
    let reply = agent().get(&setup.browser_download_url).call().map_err(|_| OFFLINE)?;
    let mut body = reply.into_body().into_reader();
    let mut file = File::create(to).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut buffer = [0; 64 * 1024];
    let (mut done, mut shown) = (0, 0);
    loop {
        let read = body.read(&mut buffer).map_err(|_| OFFLINE)?;
        if read == 0 {
            break;
        }
        hash.update(&buffer[..read]);
        file.write_all(&buffer[..read]).map_err(|e| e.to_string())?;
        done += read as u64;
        let percent = (done * 100 / setup.size.max(1)).min(100);
        if percent != shown {
            shown = percent;
            let _ = progress.send(percent);
        }
    }
    let actual: String = hash.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if !actual.eq_ignore_ascii_case(expected) {
        drop(file);
        let _ = fs::remove_file(to);
        return Err("The download was damaged. Nothing was installed.".into());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    Ok(latest(&app)?.map(|(version, _)| version.to_string()))
}

/// Downloads the new version, then closes the windows. Each one can still ask about unsaved work.
#[tauri::command(async)]
pub fn install_update(app: AppHandle, progress: Channel<u64>) -> Result<(), String> {
    let (_, setup) = latest(&app)?.ok_or("You have the latest version.")?;
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("update");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let path = folder.join("Jhalak-setup.exe");
    download(&setup, &path, &progress)?;
    *app.state::<Pending>().0.lock().unwrap() = Some(path);
    for window in app.webview_windows().values() {
        let _ = window.close();
    }
    Ok(())
}

pub fn run_pending(app: &AppHandle) {
    if let Some(setup) = app.state::<Pending>().0.lock().unwrap().take() {
        // No questions, keep the earlier choices, open Jhalak again afterwards
        let _ = Command::new(setup).args(["/P", "/R", "/UPDATE"]).spawn();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn release(tag: &str, asset: &str) -> Release {
        let asset = Asset { name: asset.into(), browser_download_url: String::new(), digest: None, size: 0 };
        Release { tag_name: tag.into(), assets: vec![asset] }
    }

    #[test]
    fn offers_only_a_newer_installer() {
        let current = Version::new(1, 9, 0);
        let offered = |tag, asset| newer(release(tag, asset), &current).map(|(v, _)| v.to_string());
        assert_eq!(offered("v1.10.0", "Jhalak_1.10.0_x64-setup.exe").as_deref(), Some("1.10.0"));
        assert_eq!(offered("v1.9.0", "Jhalak_1.9.0_x64-setup.exe"), None);
        assert_eq!(offered("v1.4.0", "Jhalak_1.4.0_x64-setup.exe"), None);
        assert_eq!(offered("v2.0.0", "notes.txt"), None);
    }
}
