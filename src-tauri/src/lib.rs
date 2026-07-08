mod pty;

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::ipc::{Channel, Response};
use tauri::State;

use pty::{default_shell, PtySession};

#[derive(Default)]
struct AppState(Mutex<HashMap<u32, PtySession>>);

#[tauri::command]
fn pty_spawn(
    state: State<'_, AppState>,
    id: u32,
    cols: u16,
    rows: u16,
    on_output: Channel<Response>,
) -> Result<(), String> {
    // Terminal 2 keeps a classic Apple-style restored session; 1 and 3 start fresh.
    let session = PtySession::spawn(&default_shell(), cols, rows, on_output, id == 2)?;
    // Replacing the slot drops any previous session, killing its shell.
    state.0.lock().map_err(|e| e.to_string())?.insert(id, session);
    Ok(())
}

#[tauri::command]
fn pty_write(state: State<'_, AppState>, id: u32, data: String) -> Result<(), String> {
    if let Some(session) = state.0.lock().map_err(|e| e.to_string())?.get_mut(&id) {
        session.write(data.as_bytes())?;
    }
    Ok(())
}

#[tauri::command]
fn pty_resize(state: State<'_, AppState>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    if let Some(session) = state.0.lock().map_err(|e| e.to_string())?.get(&id) {
        session.resize(cols, rows)?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .manage(AppState::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                use tauri::Manager;
                let window = app.get_webview_window("main").expect("no main window");
                window_vibrancy::apply_vibrancy(
                    &window,
                    window_vibrancy::NSVisualEffectMaterial::HudWindow,
                    None,
                    None,
                )
                .expect("failed to apply vibrancy");
            }
            // Vibrancy is macOS-only; elsewhere the handle is intentionally unused.
            #[cfg(not(target_os = "macos"))]
            let _ = app;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![pty_spawn, pty_write, pty_resize])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
