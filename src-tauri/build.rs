fn main() {
    // 图标在编译期由 tauri-build 打进 Windows 资源（resource.lib）；
    // 增量构建感知不到 ico 文件变化，必须显式声明，否则改了图标 exe 里还是旧的
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
