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

Increment lokal selesai di level source (2026-12-30), detail di `docs/PHASE2.md`:

- [x] Search/replace lintas file (case/kata utuh/regex, ganti satu/semua) + unit test.
- [x] Command palette (registry + fuzzy ranking, `Ctrl+K`) terintegrasi aksi yang ada.
- [x] Settings dasar: tema gelap/terang, font editor, tab size, word wrap, persisten + validasi.
- [x] Project template awal (Web Kosong, Todo, Catatan Markdown) tanpa menimpa file diam-diam.
- [x] Git lokal berbasis snapshot: init, status, diff, stage, commit, branch + peringatan konflik. Bukan protokol Git asli.
- [x] Abstraksi storage (`ProjectStorageAdapter`) + implementasi localStorage/in-memory; kontrak adapter Android SAF/app-private terdokumentasi.
- [ ] Storage Android asli (app-private + Storage Access Framework) dengan permission yang jelas. **BELUM DITES** — baru kontraknya.
- [ ] Git clone/pull/push dengan kredensial aman (remote/protokol asli).
- [ ] Terminal proses lokal yang didukung Android, dengan konfirmasi eksekusi.
- [ ] Autocomplete dasar yang lebih dalam; syntax/language support tambahan bertahap.
- [ ] Live preview yang lebih kuat; aksesibilitas lanjutan.

Gate: proyek nyata dapat dibuat, diedit, dicari, di-commit, dan preview dijalankan dari HP; tes unit/integrasi lolos; uji perangkat RAM 4 GB dicatat.

Status gate increment ini:

- [x] `npm test` lolos (57/57, 2026-12-30; 28 tes baru Phase 2: search/commands/settings/templates/git/storage, sukses/gagal/edge).
- [x] `npm run build` lolos (2026-12-30).
- [ ] Uji perangkat Android nyata (termasuk RAM 4 GB): **BELUM DITES**.
- [ ] Gate Phase 2 penuh belum lolos sampai storage Android asli + uji perangkat selesai.

## Phase 3 — AI Engine

Increment lokal selesai di level source (2026-12-30), detail di `docs/PHASE3.md`:

- [x] Provider gateway multi-provider (preset OpenAI-compatible + custom), model router/fallback berurutan pada error retryable, usage/token tracking, streaming SSE, cancellation.
- [x] Context engine dan codebase indexing terbatas tanpa indexing agresif di background; file rahasia/biner/besar dikecualikan.
- [x] AI multi-file generation/editing dengan proposal JSON, diff review, approval per file, apply atomik, riwayat perubahan, rollback.
- [x] AI debugging dari error/stack trace (JS/TS, Rust, Gradle/Kotlin) dengan rencana elite-coding; tidak ada eksekusi otomatis, menjalankan ulang tes butuh persetujuan.
- [ ] AI project architect dan workflow automation lanjutan.
- [ ] Provider AI nyata + streaming dengan key pengguna di perangkat: **BELUM DITES**.

Gate: AI dapat mengubah proyek contoh melalui approval, perubahan dapat ditolak/di-rollback, API key tidak bocor ke log/ekspor, dan kegagalan provider ditangani jelas.

Status gate increment ini:

- [x] `npm test` lolos (94/94, 2026-12-30; 37 tes baru Phase 3: providers/context/edits/debug, sukses/gagal/edge).
- [x] `npm run build` lolos (2026-12-30).
- [x] Approval/tolak/rollback, keamanan API key (sessionStorage saja + redaksi error), dan penanganan kegagalan provider teruji unit dengan fetch injeksi.
- [ ] Uji provider nyata dan perangkat Android: **BELUM DITES** — gate Phase 3 penuh belum lolos sampai itu selesai.

## Phase 4 — Advanced Development

Increment lokal selesai di level source (2026-12-30), detail di `docs/PHASE4.md`:

- [x] Diagnostics heuristik di browser (bukan LSP): kurung/kutip, error JSON berposisi, duplikat deklarasi, TODO/FIXME; outline simbol, go-to-definition per nama, rename lintas file dengan preview.
- [x] Visual builder blok (heading/text/button/image/input/list) → HTML/CSS/JS deterministik + sinkronisasi balik subset yang didukung.
- [x] API studio: request builder, variabel environment, timeout, riwayat tanpa rahasia, hanya HTTPS/localhost, metadata cloud/IP privat diblokir.
- [x] Database lokal bertipe di localStorage + query mirip SQL subset (bukan SQLite), impor/ekspor JSON.
- [x] Plugin: manifest + allowlist izin, katalog lokal, install/enable/disable/remove, eksekusi iframe sandbox tanpa allow-same-origin + bridge postMessage terbatas izin.
- [x] Security scanner pola (secret teredaksi, eval/innerHTML, http) + profiler statis (ukuran/bundle/regex lambat).
- [ ] LSP asli (hover, references semantik, code actions, formatting) dan DAP debugger.
- [ ] Plugin WebAssembly + marketplace (marketplace di Phase 6).
- [ ] Uji perangkat Android nyata (iframe plugin, request API nyata): **BELUM DITES**.

Gate: setiap bahasa/debugger/plugin yang diklaim memiliki tes dan batas dukungan tertulis; plugin tidak tepercaya tidak dapat mengakses filesystem/terminal di luar izin.

Status gate increment ini:

- [x] `npm test` lolos (138/138, 2026-12-30; 44 tes baru Phase 4: diagnostics/visual/apiStudio/database/plugins/security, sukses/gagal/edge).
- [x] `npm run build` lolos (2026-12-30).
- [x] Batas dukungan tertulis per modul di `docs/PHASE4.md` dan UI; bridge plugin menolak method di luar izin (teruji unit).
- [ ] Uji perangkat Android nyata: **BELUM DITES** — gate Phase 4 penuh belum lolos sampai itu selesai dan LSP/DAP/WASM dikerjakan.

## Phase 5 — Cloud Platform

Increment lokal selesai di level source (2026-12-30), detail di `docs/PHASE5-6.md`:

- [x] Klien GitHub: parse/validasi owner/repo/branch, URL API repo/contents/actions/artifacts, daftar workflow run + artifact repo publik (fetch terinjeksi, token opsional hanya sesi dan tidak disimpan), ringkasan status build Android + panduan unduh artifact.
- [x] Snapshot backup workspace (proyek + pengaturan + Git lokal + template) dengan versi skema, checksum, validasi, dan pratinjau konflik sebelum restore.
- [x] Generator konfigurasi deployment GitHub Pages/static hosting + checklist rilis Android; model transparansi biaya/kuota dari angka pengguna (estimasi, bukan tagihan).
- [x] Kontrak server cloud tertulis (`docs/CLOUD-CONTRACT.md`): endpoint, autentikasi, isolasi, kuota.
- [ ] Cloud workspace terisolasi per proyek, remote terminal/execution/build/debugging/emulator, artifact storage server, akun, billing: **BELUM DITES** — butuh server, baru kontraknya.
- [ ] Request GitHub API nyata + unduh/instal artifact dari perangkat Android: **BELUM DITES**.

Gate: build yang tidak sanggup lokal dapat berjalan di cloud, artifact dapat diunduh ke HP, isolasi dan batas resource teruji.

Status gate increment ini:

- [x] `npm test` lolos (163/163, 2026-12-30; tes cloud sukses/gagal/edge termasuk redaksi token dan checksum snapshot).
- [x] `npm run build` lolos (2026-12-30).
- [ ] Gate Phase 5 penuh belum lolos sampai server cloud dibangun dan daftar tes di `docs/CLOUD-CONTRACT.md` hijau di perangkat nyata.

## Phase 6 — Ecosystem

Increment lokal selesai di level source (2026-12-30), detail di `docs/PHASE5-6.md`:

- [x] Marketplace lokal ekstensi/tema/template: pencarian/filter, kompatibilitas `minAppVersion`, izin allowlist, checksum integritas, state machine install/enable/disable/remove; tema diterapkan sebagai aksen UI, template ditambahkan ke proyek, ekstensi terhubung plugin sandbox Phase 4.
- [x] Komentar review berjangkar file+baris (tambah/resolve/hapus), bundle berbagi proyek ber-checksum dengan deteksi konflik dan pilihan punyaku/punya mereka per file.
- [x] Tipe protokol sinkronisasi + reducer murni simulasi lokal (vector-clock-ish): edit bersamaan file sama menjadi konflik, tidak ditimpa diam-diam.
- [x] URL privacy policy dapat dikonfigurasi di Pengaturan > Tentang (default kosong + peringatan syarat Play).
- [x] Kontrak kolaborasi real-time tertulis (`docs/COLLABORATION-CONTRACT.md`).
- [ ] Marketplace jaringan/penandatanganan/pembayaran, collaboration real-time, shared workspace, team permission, shared AI session: **BELUM DITES** — butuh server.
- [ ] Dokumentasi publik dan rilis publik (privacy policy terbit di domain pemilik, listing Play): belum.

Gate: ekstensi dapat dicari/dipasang/dinonaktifkan/dihapus dengan pemeriksaan kompatibilitas dan izin; kolaborasi menangani konflik sinkronisasi.

Status gate increment ini:

- [x] `npm test` lolos (163/163, 2026-12-30; tes ecosystem sukses/gagal/edge termasuk checksum katalog/bundle dan konflik sinkronisasi).
- [x] `npm run build` lolos (2026-12-30).
- [ ] Gate Phase 6 penuh belum lolos sampai server marketplace/kolaborasi dibangun dan dites multi-perangkat nyata.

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
