# Arsitektur RScode

## Identitas produk

RScode adalah aplikasi mandiri yang dibangun dari nol dengan identitas, arsitektur, UI/UX, sistem, dan modulnya sendiri. Library open-source dipakai sebagai dependency/fondasi teknis, bukan sebagai basis proyek IDE lain. Tidak ada branding, struktur proyek, atau sistem ekstensi IDE lain yang menjadi fondasi RScode.

## Analisis PRD

PRD meminta platform pengembangan Android lengkap: editor, filesystem, terminal, language intelligence, Git, debugger, AI agent, visual studio, build/deployment, cloud workspace, marketplace, API studio, dan kolaborasi. Itu produk multi-fase, bukan satu rilis kecil.

Keputusan implementasi:

1. Fondasi yang benar-benar jalan didahulukan: editor, proyek, autosave/recovery, preview, terminal virtual yang jujur labelnya, dan panel AI provider.
2. Rust core dimulai dari aturan keamanan path, manifest, dan recovery yang dapat dites tanpa dependency besar.
3. Tauri 2 menjadi shell Android/desktop; frontend yang sama berjalan di browser untuk pengembangan dan pengujian.
4. Fitur PRD yang belum masuk Phase 1 tidak dihapus; semuanya dipetakan di `docs/ROADMAP.md`.
5. Pengembangan pemilik produk harus bisa dilakukan hanya dari smartphone Android, dibantu AI dan CI. Lihat `docs/DEVELOPMENT-ANDROID-ONLY.md`.
6. Keystore rilis tidak pernah masuk repo/zip/chat. Pemilik menyimpan file dan password-nya sendiri.

## Arsitektur final

```text
┌──────────────────────────────────────────────────────────────┐
│ Android App Shell (Tauri 2 + Kotlin bridge bila diperlukan) │
│ lifecycle, permission, storage access, notification, intent  │
├──────────────────────────────────────────────────────────────┤
│ RScode Frontend (React + TypeScript)                         │
│ dashboard, explorer, editor, preview, terminal UI, AI UI     │
├──────────────────────────────────────────────────────────────┤
│ RScode Core (Rust)                                           │
│ path safety, manifest, recovery, filesystem, project,        │
│ terminal process, Git, language, debugger, builder, plugin   │
├──────────────────────────────────────────────────────────────┤
│ AI Layer                                                     │
│ provider gateway, context engine, agent orchestrator,        │
│ tool execution dengan approval, evaluation                   │
├──────────────────────────────────────────────────────────────┤
│ Cloud Layer (fase lanjut)                                    │
│ workspace terisolasi, remote build/execution, artifact,      │
│ sync, deployment, collaboration                              │
├──────────────────────────────────────────────────────────────┤
│ Extension Layer (fase lanjut)                                │
│ WebAssembly sandbox, permission manifest, registry           │
└──────────────────────────────────────────────────────────────┘
```

### Batas modul

- `src/lib/fs.ts`: filesystem virtual murni, tanpa UI. Semua mutasi proyek Phase 1 lewat fungsi tervalidasi di sini.
- `src/lib/preview.ts`: menyusun dokumen preview dari file proyek; tidak menjalankan kode di origin aplikasi.
- `src/lib/terminal.ts`: interpreter perintah virtual murni di atas filesystem proyek; bukan shell sistem.
- `src/components/CodeEditor.tsx`: integrasi CodeMirror 6 dan state editor per tab.
- `src/ai/eliteCoding.ts`: workflow AI elite-coding orisinal RScode—klasifikasi tipe tugas, dispatch modul, gerbang G1-G7, sanitasi konteks, dan system prompt. Lihat `docs/AI-ELITE-CODING.md`.
- `src/components/AiPanel.tsx`: selector tipe tugas elite-coding, modul aktif, checklist G1-G7, konfigurasi provider, dan request OpenAI-compatible; API key hanya `sessionStorage`.
- `src/App.tsx`: komposisi UI, autosave/recovery, impor/ekspor, navigasi mobile.
- `crates/rscode-core`: aturan path/manifest/recovery Rust tanpa dependency eksternal pada Phase 1.
- `src-tauri`: shell native, command bridge, konfigurasi bundle Android.
- `services/` dan crate tambahan PRD dibuat pada fase ketika fungsinya benar-benar diimplementasikan, bukan sebagai folder kosong yang terlihat selesai.

### Aliran data Phase 1

```text
Pengguna
  → React UI
  → fungsi murni filesystem virtual
  → state proyek
  → autosave localStorage + recovery snapshot
  → editor / preview iframe sandbox / terminal virtual

Panel AI
  → HTTPS ke provider pilihan pengguna
  → konteks file aktif hanya bila checkbox aktif
  → jawaban ditampilkan; Phase 1 tidak mengedit file otomatis

Tauri shell
  → memuat frontend dist
  → command Rust validate_project_path
  → rscode-core
```

### Integrasi antar-modul

- Explorer, editor, preview, terminal virtual, impor/ekspor, dan AI context membaca `ProjectState` yang sama.
- Rename/hapus dari explorer memperbarui tab terbuka agar tidak menunjuk path basi.
- Terminal `mkdir`/`touch` memakai fungsi filesystem yang sama dengan explorer, jadi validasi konsisten.
- Preview membaca state proyek terbaru, bukan file terpisah.
- Rust core menerapkan aturan path yang sama sebagai fondasi filesystem native berikutnya.

## Keamanan

- Path proyek: tolak path absolut, drive Windows, segmen kosong/terlarang, dan traversal `..` di TypeScript dan Rust.
- Preview: iframe `sandbox="allow-scripts"` tanpa `allow-same-origin`.
- AI key: `sessionStorage` saja; tidak di source, `localStorage`, log, atau ekspor proyek.
- AI Phase 1 tidak menjalankan command dan tidak mengedit file otomatis. Agent fase berikutnya wajib approval per aksi destruktif/eksekusi.
- Terminal Phase 1 virtual dan allowlist perintah; tidak ada akses shell Android.
- Keystore/password/private key tidak masuk repo, zip, artifact CI debug, atau chat.
- Plugin fase lanjut wajib sandbox WebAssembly + permission manifest; ekstensi belum tepercaya tidak mendapat filesystem/terminal penuh.
- Cloud fase lanjut wajib isolasi workspace, resource limit, audit log, dan komunikasi terenkripsi.

## Teknologi dan versi terverifikasi

Versi npm berikut diverifikasi dari registry saat Phase 1 dibuat dan dipin persis di `package.json`:

| Teknologi | Versi | Alasan |
|---|---:|---|
| React / React DOM | 19.3.1 | UI komponen mobile-first |
| TypeScript | 7.1.2 | Type safety frontend |
| Vite | 8.4.6 | Dev server/build frontend untuk Tauri |
| CodeMirror | 6.0.2 | Editor modular yang ringan untuk mobile webview |
| Vitest | 5.1.2 | Unit test logika murni |
| Tauri API | 2.13.0 | Bridge frontend ke shell native |
| Tauri CLI | 2.13.1 | Init/build Android |
| Tauri crate | 2.13.1 | Runtime Rust shell |
| tauri-build | 2.8.1 | Build script Tauri |

Bahasa editor Phase 1 memakai paket CodeMirror resmi untuk JavaScript/TypeScript/JSX, HTML, CSS, JSON, Markdown, Python, dan Rust. Bahasa PRD lain masuk lewat language extension/LSP fase berikutnya, bukan diklaim sudah ada.

## Keputusan yang belum final

- Storage Android asli: Storage Access Framework vs app-private storage vs sinkronisasi cloud, diputuskan sebelum Phase 2 dengan uji perangkat.
- Terminal asli: proses lokal Android terbatas; pekerjaan berat diarahkan ke cloud workspace.
- Database lokal: SQLite direncanakan PRD, tetapi Phase 1 memakai `localStorage` agar fondasi editor/proyek dapat dites tanpa native bridge.
- AI agent multi-file: hanya setelah approval UI, diff review, dan rollback tersedia.
