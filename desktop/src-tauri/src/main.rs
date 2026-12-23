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
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::webview::{DownloadEvent, NewWindowFeatures, NewWindowResponse};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, RunEvent, Url, WebviewBuilder, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry};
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

// The agent's browser: its DevTools port once it is started (browser_start).
#[derive(Default)]
struct AgentBrowser {
    port: Mutex<Option<u16>>,
}

#[derive(Default)]
struct Downloads {
    pending: Mutex<Option<(Instant, PathBuf)>>,
    last_dir: Mutex<Option<PathBuf>>,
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
fn choose(app: AppHandle, data: String, llama: String, sd: bool) -> Result<(), String> {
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
    if sd {
        c.insert("installSd".into(), true.into()); // the server downloads it on this start (models/sd-install.ts)
    }
    let file = config_file(&app)?;
    fs::create_dir_all(file.parent().unwrap()).map_err(fail)?;
    fs::write(&file, serde_json::to_string_pretty(&Value::Object(c)).map_err(fail)?).map_err(fail)
}

fn spawn(app_dir: &Path, default_data: &Path, flag: &Path, log: &Path, append: bool, port: u16) -> std::io::Result<Child> {
    let out = OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(log)?;
    let mut cmd = Command::new(app_dir.join(if cfg!(windows) { "trev-llm-server.exe" } else { "trev-llm-server" })); // the bundled Node, renamed (scripts/stage.mjs)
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

// The agent's browser in the desktop app: webviews laid over the browser view (client lib/native-browser.ts says
// where), one per tab of each chat, which the user uses directly, smoothly and sharp, and the app's server drives
// through their DevTools port (server/src/agent/browser.ts). They share a data folder of their own and the same
// arguments, so they are one browser process apart from the app's, and that port reaches them and not the app's pages.
// Out of sight they are moved away rather than hidden, so their pages go on drawing for the agent.
const AWAY: f64 = -30000.0;
const PREFIX: &str = "agent-";
const POPUP: &str = "agent-pop-"; // a tab a page opened, in a window of its own (popup)

fn agent_webview(app: &AppHandle, label: &str, port: u16) -> Result<(), String> {
    let window = app.get_window("main").ok_or("The window is gone")?;
    // which tab it is, in its first address, for the server to find its page among them (a script run as pages load
    // does not run on this first blank one)
    let (handle, dl) = (app.clone(), app.clone());
    let browser = WebviewBuilder::new(label, WebviewUrl::External(Url::parse(&format!("about:blank#{label}")).map_err(fail)?))
        .data_directory(home(app)?.join("agent-browser"))
        .additional_browser_args(&format!("--remote-debugging-port={port}"))
        .on_new_window(move |_url, features| popup(&handle, features))
        .on_download(move |_wv, event| handle_download(&dl, event));
    window.add_child(browser, LogicalPosition::new(AWAY, AWAY), LogicalSize::new(800.0, 600.0)).map_err(fail)?;
    Ok(())
}

// A page of the agent's browser that opens a tab of its own (a link to a new tab, window.open, a sign-in window): a
// window of its own above the app's, as a browser shows a sign-in, still the opener's (window.opener answers) and in
// the same browser, so the server drives it as one of the chat's tabs; it finds it by the name put in its pages
// (__trevLabel). Not laid in the browser view: WebView2 hands the new page only to a window's own webview, and one moved
// into the app's window takes over how the app's own page is sized.
fn popup(app: &AppHandle, features: NewWindowFeatures) -> NewWindowResponse<Wry> {
    static MADE: AtomicUsize = AtomicUsize::new(0);
    let label = format!("{POPUP}{}", MADE.fetch_add(1, Ordering::SeqCst) + 1);
    let (handle, dl) = (app.clone(), app.clone());
    let Ok(blank) = Url::parse("about:blank") else { return NewWindowResponse::Deny };
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank))
        .title("Trev LLM · page")
        .inner_size(1000.0, 760.0) // the page's own size (window.open's features) wins
        .window_features(features) // and the opener's WebView2 environment: the same browser, the same DevTools port
        .initialization_script(&format!("window.__trevLabel = {label:?};"))
        .on_document_title_changed(|w, title| {
            let _ = w.set_title(&format!("{title} · Trev LLM"));
        })
        .on_new_window(move |_url, features| popup(&handle, features))
        .on_download(move |_wv, event| handle_download(&dl, event));
    if let Some(main) = app.get_webview_window("main") {
        // above the app's window, minimized with it
        let Ok(owned) = builder.parent(&main) else { return NewWindowResponse::Deny };
        builder = owned;
    }
    match builder.build() {
        Ok(window) => NewWindowResponse::Create { window },
        Err(_) => NewWindowResponse::Deny,
    }
}

// Starts the agent's browser (a spare webview out of sight) and returns its DevTools port; the same port after.
// async, as browser_new: a sync command runs on the main thread inside the page's IPC call, where WebView2 never
// finishes making a webview, so the call never returned (the webview stuck at about:blank, the app's page waiting)
#[tauri::command]
async fn browser_start(app: AppHandle) -> Result<u16, String> {
    let state = app.state::<AgentBrowser>();
    let mut port = state.port.lock().unwrap();
    if let Some(p) = *port {
        return Ok(p);
    }
    let p = TcpListener::bind(("127.0.0.1", 0)).and_then(|l| l.local_addr()).map_err(fail)?.port();
    agent_webview(&app, "agent-spare", p)?;
    *port = Some(p);
    Ok(p)
}

// A tab's webview, out of sight until placed (the server asks for it: a chat's first page, a new tab).
#[tauri::command]
async fn browser_new(app: AppHandle, label: String) -> Result<(), String> {
    if !label.starts_with(PREFIX) || app.get_webview(&label).is_some() {
        return Ok(());
    }
    let port = app.state::<AgentBrowser>().port.lock().unwrap().ok_or("The agent's browser is not started")?;
    agent_webview(&app, &label, port)
}

#[tauri::command]
fn browser_close(app: AppHandle, label: String) -> Result<(), String> {
    match app.get_webview(&label) {
        Some(_) if label.starts_with(POPUP) => app.get_window(&label).map_or(Ok(()), |w| w.close().map_err(fail)),
        Some(w) if label.starts_with(PREFIX) && label != "agent-spare" => w.close().map_err(fail),
        _ => Ok(()),
    }
}

// Lays the tab `label` on the view's page (logical pixels of the window), every other one out of sight; `shown` false
// moves it away too.
#[tauri::command]
fn browser_place(app: AppHandle, label: String, x: f64, y: f64, width: f64, height: f64, shown: bool) -> Result<(), String> {
    for (l, w) in app.webviews() {
        if l.starts_with(POPUP) {
            // in a window of its own: brought up when the view shows its tab
            if shown && l == label {
                let _ = w.window().set_focus();
            }
            continue;
        }
        if !l.starts_with(PREFIX) {
            continue;
        }
        if shown && l == label {
            w.set_position(LogicalPosition::new(x, y)).map_err(fail)?;
            w.set_size(LogicalSize::new(width.max(1.0), height.max(1.0))).map_err(fail)?;
        } else if shown || l == label {
            w.set_position(LogicalPosition::new(AWAY, AWAY)).map_err(fail)?;
        }
    }
    Ok(())
}

// Keys back to the app's page, after a shortcut of the app was pressed in a tab (the server passes it on).
#[tauri::command]
fn browser_focus_app(app: AppHandle) -> Result<(), String> {
    app.get_webview("main").ok_or("The window is gone")?.set_focus().map_err(fail)
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => ' ',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "download".to_string()
    } else {
        trimmed.to_string()
    }
}

fn valid_ext(name: &str) -> Option<String> {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty() && e.len() <= 10 && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .map(|e| e.to_string())
}

#[tauri::command]
async fn pick_save_path(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let clean = sanitize_filename(&name);
    let mut dialog = app.dialog().file();
    if let Some(main) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&main);
    }
    dialog = dialog.set_file_name(&clean);
    if let Some(ext) = valid_ext(&clean) {
        dialog = dialog.add_filter(ext.to_ascii_uppercase(), &[ext.as_str()]).add_filter("All files", &["*"]);
    }
    let start_dir = app
        .state::<Downloads>()
        .last_dir
        .lock()
        .unwrap()
        .clone()
        .or_else(|| app.path().download_dir().ok());
    if let Some(dir) = start_dir {
        dialog = dialog.set_directory(dir);
    }
    let picked = dialog.blocking_save_file().and_then(|p| p.into_path().ok());
    let state = app.state::<Downloads>();
    if let Some(ref path) = picked {
        if let Some(parent) = path.parent() {
            *state.last_dir.lock().unwrap() = Some(parent.to_path_buf());
        }
        *state.pending.lock().unwrap() = Some((Instant::now(), path.clone()));
        Ok(Some(path.display().to_string()))
    } else {
        *state.pending.lock().unwrap() = None;
        Ok(None)
    }
}

fn handle_download(app: &AppHandle, event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { destination, .. } => {
            let state = app.state::<Downloads>();
            if let Some((at, picked)) = state.pending.lock().unwrap().take() {
                if at.elapsed() < Duration::from_secs(30) {
                    *destination = picked;
                    return true;
                }
            }
            let default_name = destination
                .file_name()
                .and_then(|n| n.to_str())
                .map(sanitize_filename)
                .unwrap_or_else(|| "download".to_string());
            let default_dir = state
                .last_dir
                .lock()
                .unwrap()
                .clone()
                .or_else(|| destination.parent().map(Path::to_path_buf))
                .or_else(|| app.path().download_dir().ok());
            let picked = std::thread::spawn(move || {
                let mut dialog = rfd::FileDialog::new().set_file_name(&default_name);
                if let Some(ext) = valid_ext(&default_name) {
                    dialog = dialog.add_filter(ext.to_ascii_uppercase(), &[ext.as_str()]).add_filter("All files", &["*"]);
                }
                if let Some(dir) = default_dir {
                    dialog = dialog.set_directory(dir);
                }
                dialog.save_file()
            })
            .join()
            .ok()
            .flatten();
            if let Some(path) = picked {
                if let Some(parent) = path.parent() {
                    *state.last_dir.lock().unwrap() = Some(parent.to_path_buf());
                }
                *destination = path;
                true
            } else {
                false
            }
        }
        _ => true,
    }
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
    if url.scheme() == "blob" {
        if let Ok(inner) = Url::parse(url.path()) {
            return own(&inner);
        }
    }
    matches!(url.scheme(), "tauri" | "asset") || matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "tauri.localhost"))
}

fn safe_external(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto")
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
        .plugin(tauri_plugin_notification::init())
        // without its script that takes every target=_blank click: it calls an IPC command the server's pages may not
        // use, so the click did nothing; such links reach on_new_window below instead
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .manage(Server::default())
        .manage(AgentBrowser::default())
        .manage(Downloads::default())
        .invoke_handler(tauri::generate_handler![first_run, choose, start, browser_start, browser_new, browser_close, browser_place, browser_focus_app, pick_save_path])
        .setup(|app| {
            let (nav, popup, dl) = (app.handle().clone(), app.handle().clone(), app.handle().clone());
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Trev LLM")
                .inner_size(1360.0, 880.0)
                .min_inner_size(820.0, 560.0)
                .center()
                // Let WebView2 handle HTML5 dragover/drop (including folder drops via webkitGetAsEntry) directly instead of Tauri's native handler intercepting it.
                .disable_drag_drop_handler()
                .on_navigation(move |url| {
                    if own(url) {
                        return true;
                    }
                    if safe_external(url) {
                        let _ = nav.opener().open_url(url.as_str(), None::<&str>);
                    }
                    false
                })
                // a link that opens a new tab (an outside site, a file of the app's) opens in the default browser
                .on_new_window(move |url, _features| {
                    if safe_external(&url) {
                        let _ = popup.opener().open_url(url.as_str(), None::<&str>);
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_download(move |_wv, event| handle_download(&dl, event))
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Trev LLM could not start")
        .run(|app, event| match event {
            RunEvent::Exit => stop_server(app),
            // the hidden windows of tabs pages opened (popup) would keep the app running without it
            RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } if label == "main" => app.exit(0),
            _ => {}
        });
}
