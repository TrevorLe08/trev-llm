// Trev LLM as a desktop app: a window over the app's own server (Node, carried in the install folder's app\ by
// desktop/scripts/stage.mjs). The window first shows the bundled setup page (desktop/setup): on the first start it
// asks where the data and llama.cpp go and writes the config file the server reads (server/src/core/config.ts);
// then it starts the server, waits for it, and loads the app from it. Closing the window stops the server.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use serde_json::{Map, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU16, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

// Not 7331 (pnpm app, pnpm dev) or 7332 (the dev server's API): the desktop app runs beside them. Another program
// holding it moves the app to a free port, kept in the config file (pick_port).
const PORT: u16 = 7333;
#[cfg(windows)]
const NO_WINDOW: u32 = 0x0800_0000;

#[derive(Default)]
struct Server {
    child: Mutex<Option<Child>>,
    started: AtomicBool,
    quitting: AtomicBool,
    port: AtomicU16,
}

fn fail<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// The same file as the server's CONFIG_FILE: %APPDATA%\trev-llm\config.json, or TREV_CONFIG (which the server gets too).
fn config_file(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = std::env::var_os("TREV_CONFIG") {
        return Ok(PathBuf::from(p));
    }
    Ok(app.path().config_dir().map_err(fail)?.join("trev-llm").join("config.json"))
}

// Whether this app's server answers there: 200, or 401 when it is locked (another program's page answers 404).
fn up(port: u16) -> bool {
    let Ok(mut s) = TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(500)) else {
        return false;
    };
    let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
    if s.write_all(b"GET /api/settings/privacy HTTP/1.0\r\nHost: localhost\r\n\r\n").is_err() {
        return false;
    }
    let mut buf = [0u8; 12];
    matches!(s.read(&mut buf), Ok(12) if buf.starts_with(b"HTTP/1.") && (&buf[9..12] == b"200" || &buf[9..12] == b"401"))
}

// Nothing answers on the port and it can be taken.
fn free(port: u16) -> bool {
    TcpStream::connect_timeout(&([127, 0, 0, 1], port).into(), Duration::from_millis(300)).is_err() && TcpListener::bind(("127.0.0.1", port)).is_ok()
}

// The port kept in the config file (7333 at first), or, when another program holds it, a free one the system gives,
// kept from then on: the window's settings (look, profile) belong to its address, so it must not change each start.
fn pick_port(app: &AppHandle) -> Result<u16, String> {
    let file = config_file(app)?;
    let mut c: Map<String, Value> = fs::read_to_string(&file).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let port = c.get("port").and_then(Value::as_u64).and_then(|p| u16::try_from(p).ok()).unwrap_or(PORT);
    if up(port) || free(port) {
        return Ok(port);
    }
    let port = TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(fail)?.port();
    c.insert("port".into(), port.into());
    fs::create_dir_all(file.parent().unwrap()).map_err(fail)?;
    fs::write(&file, serde_json::to_string_pretty(&Value::Object(c)).map_err(fail)?).map_err(fail)?;
    Ok(port)
}

#[derive(Serialize)]
struct Folders {
    data: String,
    llama: String,
}

// None: set up already (a config file exists, from an earlier start or the dev setup). Else the folders to suggest.
#[tauri::command]
fn first_run(app: AppHandle) -> Result<Option<Folders>, String> {
    if config_file(&app)?.exists() {
        return Ok(None);
    }
    let base = home(&app)?;
    Ok(Some(Folders { data: base.join("data").display().to_string(), llama: base.join("llama").display().to_string() }))
}

// %LOCALAPPDATA%\Trev LLM: the folders suggested on the first start, and the server's default data folder.
fn home(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().local_data_dir().map_err(fail)?.join("Trev LLM"))
}

// The folders picked on the first start: made (and checked writable), then kept in the config file.
#[tauri::command]
fn choose(app: AppHandle, data: String, llama: String) -> Result<(), String> {
    let (data, llama) = (PathBuf::from(data.trim()), PathBuf::from(llama.trim()));
    if !data.is_absolute() || !llama.is_absolute() {
        return Err("Give each folder's whole path, e.g. D:\\Trev LLM\\data".into());
    }
    if data == llama {
        return Err("Pick two different folders (llama.cpp's may be inside the data folder).".into());
    }
    for dir in [&data, &llama] {
        let probe = dir.join(".trev-probe");
        fs::create_dir_all(dir).and_then(|_| File::create(&probe)).and_then(|_| fs::remove_file(&probe)).map_err(|e| format!("The app cannot write in {}: {e}", dir.display()))?;
    }
    let mut c = Map::new();
    c.insert("dataDir".into(), Value::String(data.display().to_string()));
    if llama != data.join("llama") {
        c.insert("llamaDir".into(), Value::String(llama.display().to_string()));
    }
    let file = config_file(&app)?;
    fs::create_dir_all(file.parent().unwrap()).map_err(fail)?;
    fs::write(&file, serde_json::to_string_pretty(&Value::Object(c)).map_err(fail)?).map_err(fail)
}

fn spawn(app_dir: &Path, default_data: &Path, flag: &Path, log: &Path, append: bool, port: u16) -> std::io::Result<Child> {
    let out = OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(log)?;
    let mut cmd = Command::new(app_dir.join("node.exe"));
    cmd.args(["--experimental-transform-types", "--no-warnings", "src/index.ts"])
        .current_dir(app_dir.join("server"))
        .env("API_PORT", port.to_string())
        .env("TREV_RESTART_FLAG", flag)
        .env("TREV_DEFAULT_DATA", default_data)
        .stdin(Stdio::null())
        .stdout(out.try_clone()?)
        .stderr(out);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(NO_WINDOW);
    }
    cmd.spawn()
}

// Runs the server, and again when it stops to start again (Settings → Storage writes the flag file first); stopping
// any other way is an error the user is told about, with the log.
fn supervise(app: AppHandle, app_dir: PathBuf, log: PathBuf, port: u16) -> Result<(), String> {
    let flag = std::env::temp_dir().join(format!("trev-llm-restart-{}", std::process::id()));
    let default_data = home(&app)?.join("data");
    std::thread::spawn(move || {
        let server = app.state::<Server>();
        let mut append = false;
        loop {
            match spawn(&app_dir, &default_data, &flag, &log, append, port) {
                Ok(c) => *server.child.lock().unwrap() = Some(c),
                Err(e) => return stopped(&app, &format!("The app's server could not start: {e}")),
            }
            append = true;
            loop {
                std::thread::sleep(Duration::from_millis(300));
                let mut child = server.child.lock().unwrap();
                if !matches!(child.as_mut().map(|c| c.try_wait()), Some(Ok(None))) {
                    *child = None;
                    break;
                }
            }
            if server.quitting.load(Ordering::SeqCst) {
                return;
            }
            if flag.exists() {
                let _ = fs::remove_file(&flag);
                continue;
            }
            return stopped(&app, &format!("The app's server stopped. What it wrote is in {}", log.display()));
        }
    });
    Ok(())
}

fn stopped(app: &AppHandle, text: &str) {
    app.dialog().message(text).title("Trev LLM").kind(MessageDialogKind::Error).blocking_show();
    app.exit(1);
}

// Starts the server (unless one answers already: another window of this app) and loads the app from it.
#[tauri::command]
async fn start(app: AppHandle) -> Result<(), String> {
    let log = config_file(&app)?.with_file_name("server.log");
    let server = app.state::<Server>();
    if !server.started.swap(true, Ordering::SeqCst) {
        let port = pick_port(&app)?;
        server.port.store(port, Ordering::SeqCst);
        if !up(port) {
            let app_dir = app.path().resource_dir().map_err(fail)?.join("app");
            supervise(app.clone(), app_dir, log.clone(), port)?;
        }
    }
    let port = server.port.load(Ordering::SeqCst);
    let t = Instant::now();
    while !up(port) {
        if t.elapsed() > Duration::from_secs(300) {
            return Err(format!("The app's server did not answer in 5 minutes. What it wrote is in {}", log.display()));
        }
        std::thread::sleep(Duration::from_millis(400));
    }
    let w = app.get_webview_window("main").ok_or("The window is gone")?;
    w.navigate(Url::parse(&format!("http://localhost:{port}/")).map_err(fail)?).map_err(fail)
}

// The server and what it started (llama.cpp's routers), so no model stays in the GPU's memory.
fn stop_server(app: &AppHandle) {
    let server = app.state::<Server>();
    server.quitting.store(true, Ordering::SeqCst);
    let child = server.child.lock().unwrap().take();
    if let Some(mut c) = child {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("taskkill").args(["/PID", &c.id().to_string(), "/T", "/F"]).creation_flags(NO_WINDOW).status();
        }
        let _ = c.kill();
        let _ = c.wait();
    }
}

// Pages of the app stay in the window; any other address it goes to opens in the default browser.
fn own(url: &Url) -> bool {
    matches!(url.scheme(), "tauri" | "asset") || matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "tauri.localhost"))
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        // without its script that takes every target=_blank click: it calls an IPC command the server's pages may not
        // use, so the click did nothing; such links reach on_new_window below instead
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .manage(Server::default())
        .invoke_handler(tauri::generate_handler![first_run, choose, start])
        .setup(|app| {
            let (nav, popup) = (app.handle().clone(), app.handle().clone());
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Trev LLM")
                .inner_size(1360.0, 880.0)
                .min_inner_size(820.0, 560.0)
                .center()
                .on_navigation(move |url| {
                    if own(url) {
                        return true;
                    }
                    let _ = nav.opener().open_url(url.as_str(), None::<&str>);
                    false
                })
                // a link that opens a new tab (an outside site, a file of the app's) opens in the default browser
                .on_new_window(move |url, _features| {
                    let _ = popup.opener().open_url(url.as_str(), None::<&str>);
                    tauri::webview::NewWindowResponse::Deny
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Trev LLM could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                stop_server(app);
            }
        });
}
