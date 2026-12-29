#[tauri::command]
fn validate_project_path(path: String) -> Result<String, String> {
    rscode_core::normalize_project_path(&path).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![validate_project_path])
        .run(tauri::generate_context!())
        .expect("error while running RScode");
}
