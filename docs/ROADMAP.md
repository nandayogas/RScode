# Roadmap RScode

Aturan tahap: jangan lompat ke tahap berikutnya sebelum tahap berjalan lolos gate-nya. Fitur PRD tidak dihapus; fitur yang belum dikerjakan ditunda ke fase yang tertulis di sini.

## Phase 1 — Foundation / MVP slice (sekarang)

Isi:

- Shell frontend mobile-first + scaffold Tauri 2 Android.
- Editor CodeMirror 6 multi-tab, line number, syntax highlighting bahasa awal, search editor.
- Filesystem proyek virtual persisten, CRUD file/folder, validasi path, impor/ekspor JSON.
- Autosave + recovery.
- Preview HTML/CSS/JS sandbox.
- Terminal virtual allowlist di atas filesystem proyek.
- Panel AI OpenAI-compatible dengan API key `sessionStorage`, terintegrasi workflow elite-coding RScode: selector tipe tugas, dispatch modul, checklist G1-G7, dan system prompt baca-sebelum-tulis/verifikasi/BELUM DITES.
- Rust core: path safety, manifest, recovery snapshot.
- Dokumentasi arsitektur, Android-only development, keystore, CI debug APK.

Gate Phase 1:

- [x] `npm test` lolos (18/18, 2026-12-30) (sukses, gagal, edge filesystem/preview/terminal).
- [x] `npm run build` lolos (2026-12-30).
- [x] `cargo test -p rscode-core` lolos (4/4, 2026-12-30).
- [ ] Debug APK arm64 berhasil dibangun lokal atau CI.
- [ ] APK terinstal dan smoke test di perangkat Android nyata: buka aplikasi, edit file, autosave setelah aplikasi ditutup/dibuka, preview, terminal virtual, panel AI tanpa key menampilkan setup state.
- [x] Zip source terverifikasi tidak berisi keystore/password/private key/`.env` (2026-12-30).

Status gate dicatat apa adanya di README. Item yang belum dijalankan ditulis **BELUM DITES**.

## Phase 2 — Core IDE

- Storage Android asli (app-private + Storage Access Framework) dengan permission yang jelas.
- Search/replace lintas file, command palette, autocomplete dasar yang lebih dalam.
- Syntax/language support tambahan bertahap.
- Terminal proses lokal yang didukung Android, dengan konfirmasi eksekusi.
- Git dasar: init, status, diff, stage, commit, branch, clone/pull/push dengan kredensial aman.
- Live preview yang lebih kuat dan project template awal.
- Settings dasar, tema, font editor, aksesibilitas.

Gate: proyek nyata dapat dibuat, diedit, dicari, di-commit, dan preview dijalankan dari HP; tes unit/integrasi lolos; uji perangkat RAM 4 GB dicatat.

## Phase 3 — AI Engine

- Provider gateway multi-provider, model router, fallback, usage/token tracking, streaming, cancellation.
- Context engine dan codebase indexing bertahap tanpa indexing agresif di background.
- AI multi-file generation/editing dengan diff review, approval, riwayat perubahan, rollback.
- AI debugging dari error/stack trace dengan persetujuan sebelum menjalankan ulang tes.
- AI project architect dan workflow automation.

Gate: AI dapat mengubah proyek contoh melalui approval, perubahan dapat ditolak/di-rollback, API key tidak bocor ke log/ekspor, dan kegagalan provider ditangani jelas.

## Phase 4 — Advanced Development

- LSP untuk bahasa prioritas, diagnostics, hover, go-to-definition, references, rename symbol, code actions, formatting.
- DAP debugger sesuai runtime/bahasa yang didukung.
- Plugin system WebAssembly tersandbox + permission manifest.
- Visual development studio dengan sinkronisasi kode.
- API/backend studio, database browser/SQL editor.
- Security scanner dan performance profiler.

Gate: setiap bahasa/debugger/plugin yang diklaim memiliki tes dan batas dukungan tertulis; plugin tidak tepercaya tidak dapat mengakses filesystem/terminal di luar izin.

## Phase 5 — Cloud Platform

- Cloud workspace terisolasi per proyek.
- Remote terminal, execution, build, debugging, emulator bila layak.
- Artifact storage, snapshot/backup, sync, deployment.
- Transparansi biaya, kuota, dan resource.

Gate: build yang tidak sanggup lokal dapat berjalan di cloud, artifact dapat diunduh ke HP, isolasi dan batas resource teruji.

## Phase 6 — Ecosystem

- Extension marketplace, theme marketplace, template marketplace.
- Collaboration real-time, shared workspace, komentar, code review, team permission, shared AI session.
- Dokumentasi publik dan rilis publik.

Gate: ekstensi dapat dicari/dipasang/dinonaktifkan/dihapus dengan pemeriksaan kompatibilitas dan izin; kolaborasi menangani konflik sinkronisasi.

## Pemetaan fitur PRD

| Area PRD | Fase |
|---|---|
| Editor, explorer, autosave/recovery, preview awal | 1 |
| Storage Android asli, Git, terminal asli, command palette | 2 |
| AI chat lanjutan, agent, multi-file, AI debug | 3 |
| LSP, DAP, visual studio, plugin, API/database studio | 4 |
| Cloud workspace/build/deployment | 5 |
| Marketplace, kolaborasi, team, rilis publik | 6 |
| Monetisasi Free/Pro/Team/Enterprise | Setelah validasi biaya dan produk inti |

Tidak ada fitur PRD yang dihapus dari roadmap ini.
