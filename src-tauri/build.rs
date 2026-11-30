fn main() {
    for path in [
        "icons/icon.png",
        "icons/128x128@2x.png",
        "icons/128x128.png",
        "icons/32x32.png",
        "icons/icon.icns",
        "icons/icon.ico",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    tauri_build::build()
}
