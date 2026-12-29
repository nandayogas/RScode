# RScode — Ringkasan PRD

Dokumen ini ringkasan setia dari PRD v1.0 yang diberikan pemilik produk. Ini bukan klaim bahwa semua fitur sudah terimplementasi.

## Produk

- Nama: RScode
- Kategori: Mobile-First AI Development Environment
- Platform utama: Android
- Fondasi: Rust
- Prinsip: **Your Phone Is Your Development Machine**
- Visi: siapa pun dapat membangun software profesional hanya dengan smartphone.
- Target: pemula, mobile developer, developer profesional, pelajar/mahasiswa tanpa PC, independent creator, dan AI-assisted developer.

## Prinsip

Mobile-first, AI-native, Rust-powered, local + cloud, offline-capable, accessible, dan secure by design. AI, terminal, plugin, akses file, serta cloud execution harus punya izin yang jelas. AI tidak boleh menjalankan perintah berbahaya atau menimpa pekerjaan pengguna tanpa persetujuan yang sesuai.

## Arsitektur target

1. Android application layer: Kotlin, Android SDK/NDK, Tauri 2, native bridge.
2. Frontend: React, TypeScript, CodeMirror 6, responsive UI.
3. Rust core engine: crate modular untuk filesystem, runtime, terminal, project, language/LSP, debugger/DAP, Git, builder, plugin, database, security, recovery, profiler, workflow, AI orchestrator, context, dan code indexer.
4. AI layer: provider gateway multi-provider, model router, agent orchestrator, context manager, codebase indexer, tool execution dengan approval, memory, prompt management, evaluation.
5. Cloud layer: workspace terisolasi, remote terminal/build/execution/emulator, artifact storage, sync, deployment, collaboration.
6. Extension layer: API, registry, sandbox WebAssembly, marketplace tema/bahasa/UI/tool.

## Modul target

Editor profesional, file explorer, terminal terintegrasi, language intelligence/LSP, Git, debugging/DAP, AI chat dan autonomous agent yang dapat ditinjau, visual development studio, build/execution lokal + cloud, cloud workspace, extension marketplace, API/backend studio, dan collaboration.

Bahasa target bertahap: Rust, JavaScript, TypeScript, HTML, CSS, Python, Java, Kotlin, C, C++, Go, PHP, JSON, YAML, Markdown, SQL.

## UX dan keamanan

Navigasi utama: Home, Projects, Editor, AI, Terminal, Extensions, Settings. Editor mobile harus mendukung tab, line number, toolbar konteks, panel terminal/AI, indikator error, autosave, crash recovery, keyboard eksternal, aksesibilitas, tema terang/gelap, tablet/foldable.

Keamanan wajib: penyimpanan API key aman, permission project, konfirmasi eksekusi terminal, approval aksi AI, sandbox plugin, isolasi workspace, komunikasi cloud terenkripsi, autentikasi aman, audit log, backup/recovery, dan pemeriksaan kerentanan dependency.

## Performa dan monetisasi

Target awal diuji di Android RAM 4 GB dengan fitur disesuaikan, UI responsif, autosave tidak mengganggu pengetikan, terminal tidak memblokir editor, proses berat dapat dialihkan ke cloud, dan pemulihan setelah crash. Angka final ditetapkan lewat benchmark perangkat nyata.

Model bisnis yang dipertimbangkan: Free, Pro, Team, Enterprise. Harga/batas ditentukan setelah validasi biaya infrastruktur.

## Roadmap

1. **Phase 1 — Foundation:** Android shell, Rust core, native bridge, UI, file explorer, editor, database lokal, project management. Selesai bila pengguna dapat membuat project, membuka/mengedit/menyimpan file, dan mengelola folder dari Android.
2. **Phase 2 — Core IDE:** syntax highlighting, language support, autocomplete, terminal, Git, search, command palette, live preview.
3. **Phase 3 — AI Engine:** AI chat, provider gateway, konteks project, code generation, multi-file editing, AI debugging, agent execution, approval.
4. **Phase 4 — Advanced Development:** LSP, DAP, plugin, visual development, API/database studio, security scanner, profiler.
5. **Phase 5 — Cloud Platform:** cloud workspace, remote terminal/build/execution, artifact, sync, deployment.
6. **Phase 6 — Ecosystem:** extension/template marketplace, collaboration, team workspace, public release, dokumentasi.

## MVP

Android shell, Rust core, file explorer, editor profesional, multi-tab, syntax highlighting, autocomplete dasar, terminal terintegrasi, preview HTML/CSS/JS, Git dasar, AI chat, AI multi-file generation, project management, autosave/recovery, settings dasar.

Cloud build, debugger kompleks, marketplace publik, kolaborasi real-time, dan AI agent tingkat lanjut masuk fase berikutnya.

## Keputusan teknis awal

Android, Rust core, Kotlin native integration, React + TypeScript, Tauri 2, CodeMirror 6, Tree-sitter, Tokio, SQLite, AI multi-provider, eksekusi hybrid, build local + cloud, plugin WebAssembly tersandbox, secure local bridge dan cloud API. Tauri Android harus dibuktikan lewat proof of concept; bila menghambat, Android native shell + Rust library via JNI tetap opsi.

## Definition of Done produk

RScode belum selesai hanya karena UI jadi. Produk harus dapat diinstal di Android, membuka/menyimpan project, editor dan terminal benar-benar berfungsi untuk perintah yang didukung, AI terhubung ke provider dan dapat mengubah file dengan persetujuan, preview berjalan, build menghasilkan artifact valid, error informatif, project pulih setelah crash, permission/keamanan teruji, dan fitur utama melewati pengujian perangkat nyata.

**RSCODE — Build. Code. Debug. Deploy. No PC Required.**
