#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

struct ServerChild(Mutex<Option<Child>>);

fn resolve_node_binary() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let name = if cfg!(target_os = "windows") { "ogs-node.exe" } else { "ogs-node" };
            let candidate = dir.join(name);
            if candidate.exists() {
                return candidate;
            }
        }
    }
    PathBuf::from(if cfg!(target_os = "windows") { "node.exe" } else { "node" })
}

fn resolve_runtime_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(res_dir) = app.path().resource_dir() {
        let bundled = res_dir.join("runtime");
        if bundled.join("server").join("standalone.mjs").exists() {
            return Ok(bundled);
        }
    }
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("runtime");
    if dev.join("server").join("standalone.mjs").exists() {
        return Ok(dev);
    }
    Err("Could not locate Open Gen Studio runtime directory".to_string())
}

fn resolve_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    if let Ok(override_dir) = std::env::var("OGS_DATA_DIR") {
        let p = PathBuf::from(override_dir);
        std::fs::create_dir_all(&p).map_err(|e| format!("Failed to create OGS_DATA_DIR: {e}"))?;
        return Ok(p);
    }
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app_data_dir: {e}"))?;
    let data = base.join("data");
    std::fs::create_dir_all(&data).map_err(|e| format!("Failed to create data dir: {e}"))?;
    Ok(data)
}

fn spawn_local_server(runtime_dir: &PathBuf, data_dir: &PathBuf) -> Result<(Child, String), String> {
    let node_bin = resolve_node_binary();
    let entry = runtime_dir.join("server").join("standalone.mjs");
    let dist = runtime_dir.join("dist");

    let mut cmd = Command::new(&node_bin);
    cmd.arg(&entry)
        .current_dir(runtime_dir)
        .env("OGS_ROOT", runtime_dir)
        .env("OGS_DIST_DIR", &dist)
        .env("DATA_DIR", data_dir)
        .env("OGS_PORT", "0")
        .env("OGS_EXIT_ON_STDIN_CLOSE", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start local server ({:?}): {e}", node_bin))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture local server stdout".to_string())?;

    let (tx, rx) = std::sync::mpsc::channel::<Result<String, String>>();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        loop {
            line.clear();
            match reader.read_line(&mut line) {
                Ok(0) => {
                    let _ = tx.send(Err("Local server exited before signaling readiness".to_string()));
                    break;
                }
                Ok(_) => {
                    if let Some(url) = line.trim().strip_prefix("OGS_READY ") {
                        let _ = tx.send(Ok(url.trim().to_string()));
                        break;
                    }
                }
                Err(e) => {
                    let _ = tx.send(Err(format!("Error reading server startup: {e}")));
                    break;
                }
            }
        }
    });

    match rx.recv_timeout(Duration::from_secs(15)) {
        Ok(Ok(url)) => Ok((child, url)),
        Ok(Err(err)) => {
            let _ = child.kill();
            Err(err)
        }
        Err(_) => {
            let _ = child.kill();
            Err("Timed out waiting for Open Gen Studio local server to start".to_string())
        }
    }
}

fn gpu_mode_override() -> String {
    std::env::var("OGS_GPU_MODE")
        .unwrap_or_else(|_| "auto".to_string())
        .trim()
        .to_ascii_lowercase()
}

fn configure_platform_gpu_env(mode: &str) {
    #[cfg(target_os = "linux")]
    {
        if mode == "cpu" {
            // Safe escape hatch for Linux drivers (e.g. NVIDIA/Wayland) with WebKitGTK DMABUF issues.
            if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
                std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
            }
            if std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
                std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
            }
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = mode;
}

fn main() {
    let gpu_mode = gpu_mode_override();
    configure_platform_gpu_env(&gpu_mode);

    let app = tauri::Builder::default()
        .manage(ServerChild(Mutex::new(None)))
        .setup(move |app| {
            let handle = app.handle();
            let runtime_dir = resolve_runtime_dir(handle).map_err(std::io::Error::other)?;
            let data_dir = resolve_data_dir(handle).map_err(std::io::Error::other)?;
            let (child, url) =
                spawn_local_server(&runtime_dir, &data_dir).map_err(std::io::Error::other)?;

            if let Ok(mut guard) = app.state::<ServerChild>().0.lock() {
                *guard = Some(child);
            }

            let parsed = url.parse().map_err(std::io::Error::other)?;
            #[allow(unused_mut)]
            let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::External(parsed))
                .title("Open Gen Studio")
                .inner_size(1280.0, 820.0)
                .min_inner_size(375.0, 600.0)
                .resizable(true);

            #[cfg(target_os = "windows")]
            {
                let args = match gpu_mode.as_str() {
                    "cpu" => "--disable-gpu --disable-gpu-compositing",
                    "gpu" => "--ignore-gpu-blocklist --enable-gpu-rasterization --enable-zero-copy --enable-unsafe-webgpu",
                    _ => "--enable-gpu-rasterization --enable-unsafe-webgpu",
                };
                builder = builder.additional_browser_args(args);
            }

            builder.build()?;

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Open Gen Studio desktop app");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Ok(mut guard) = app_handle.state::<ServerChild>().0.lock() {
                if let Some(mut child) = guard.take() {
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
        }
    });
}
