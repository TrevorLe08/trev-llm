// The app's own commands are named here so capabilities can grant them: the app's pages come from its server on
// localhost, a remote origin to Tauri, which reaches a command only through a capability that grants it
// (capabilities/app-pages.json); the bundled setup page's are granted in capabilities/default.json.
fn main() {
    let commands = &["first_run", "choose", "start", "browser_start", "browser_new", "browser_close", "browser_place", "browser_focus_app", "pick_save_path"];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(commands))).expect("failed to run tauri-build");
}
