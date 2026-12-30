# RScode

**Your Phone Is Your Development Machine.**

RScode adalah aplikasi mandiri yang dibangun dari nol: mobile-first AI development environment untuk Android dengan identitas, arsitektur, UI/UX, sistem, dan modulnya sendiri. Library open-source hanya dipakai sebagai dependency/fondasi teknis.

Seluruh proses pengembangan RScode dirancang agar dapat dilakukan hanya dari smartphone Android, dibantu AI dan GitHub Actions CI. Baca `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, dan `docs/DEVELOPMENT-ANDROID-ONLY.md`.

## Status jujur: Phase 1 foundation + Phase 2 Core IDE + Phase 3 AI Engine + Phase 4 Advanced + Phase 5 Cloud + Phase 6 Ecosystem increment

Repo ini adalah **fondasi Phase 1 + irisan MVP + increment Phase 2 (Core IDE) + increment Phase 3 (AI Engine) + increment Phase 4 (Advanced) + increment Phase 5 (Cloud klien) + increment Phase 6 (Ecosystem lokal)**, bukan seluruh PRD 6 fase dan bukan produk final. Detail dan batas: `docs/PHASE2.md`, `docs/PHASE3.md`, `docs/PHASE4.md`, dan `docs/PHASE5-6.md`.

### Sudah berfungsi di frontend

- Editor CodeMirror 6 multi-tab, line number, syntax highlighting JavaScript/TypeScript/JSX, HTML, CSS, JSON, Markdown, Python, Rust; pencarian editor dari basic setup CodeMirror (`Ctrl/Cmd+F`).
- Filesystem proyek virtual persisten di `localStorage`: buat/rename/hapus file dan folder, konfirmasi hapus, validasi path anti-traversal, duplikat, nama kosong, dan path unicode.
- Autosave + recovery snapshot di `localStorage`.
- Impor/ekspor proyek sebagai JSON tervalidasi.
- Preview HTML/CSS/JS di iframe `sandbox="allow-scripts"` tanpa `allow-same-origin`; CSS/JS proyek di-inline.
- Terminal **virtual** di atas filesystem proyek: `help`, `ls`, `cd`, `pwd`, `cat`, `echo`, `mkdir`, `touch`, `clear`. Ini bukan shell Android.
- Panel AI OpenAI-compatible: base URL, model, API key hanya di `sessionStorage`, timeout, tombol batal, error jelas. Tanpa provider/API key, UI menampilkan status setup dan tidak membuat jawaban palsu.
- AI RScode terintegrasi workflow **elite-coding** orisinal: selector tipe tugas (`feature`, `bugfix`, `refactor`, `review`, `research`, `security`, `quick-fix`), dispatch modul judgment/reasoning/planning/research/coding/debugging/tools/workflows/security/evaluation, checklist gerbang G1-G7 di UI, dan system prompt yang mewajibkan baca-sebelum-tulis, kode lengkap tanpa TODO sebagai hasil selesai, verifikasi sukses/gagal/edge, status jujur **BELUM DITES**, keamanan scope/rahasia, serta laporan `Status / Diubah / Jalankan / Cara tes / Belum pasti`. Lihat `docs/AI-ELITE-CODING.md` untuk atribusi MIT ke repo sumber.
- UI mobile-first dengan bottom navigation; layout tiga kolom di layar lebar.
- **Phase 2:** search/replace lintas file (case/kata utuh/regex dengan error regex invalid, ganti satu/semua).
- **Phase 2:** command palette (`Ctrl+K` / tombol Perintah) dengan fuzzy ranking; menjalankan aksi file/preview/terminal/AI/ekspor/impor dan membuka file.
- **Phase 2:** pengaturan tema gelap/terang, ukuran font editor, tab size, word wrap — tervalidasi dan persisten di `localStorage`.
- **Phase 2:** template proyek (Web Kosong, Aplikasi Todo, Catatan Markdown); ditambahkan ke folder baru tanpa menimpa, atau proyek baru dengan konfirmasi.
- **Phase 2:** Git **lokal** berbasis snapshot (init/status/diff/stage/commit/branch/riwayat). Kompatibel dengan Git dalam konsep saja — bukan format/protokol Git asli, tanpa remote/clone/pull/push/merge.
- **Phase 2:** abstraksi storage proyek (`ProjectStorageAdapter` async) dengan implementasi localStorage + in-memory; kontrak adapter Android SAF/app-private terdokumentasi di `docs/PHASE2.md` dan **BELUM DITES** di perangkat.
- **Phase 3:** AI Engine — multi-provider OpenAI-compatible (preset + custom) dengan fallback berurutan pada error retryable, streaming SSE, usage/token tracking, cancellation; context engine/index codebase terbatas yang mengecualikan file rahasia/biner/besar; edit multi-file via proposal JSON dengan diff review, approval per file, apply atomik, riwayat, dan rollback; AI debugging dari stack trace JS/TS/Rust/Gradle-Kotlin tanpa eksekusi otomatis. Detail: `docs/PHASE3.md`. Provider nyata dengan key pengguna di perangkat: **BELUM DITES**.
- **Phase 4:** diagnostics heuristik di browser (**bukan LSP**) dengan outline simbol, go-to-definition per nama, dan rename lintas file ber-preview; visual builder blok yang menghasilkan HTML/CSS/JS deterministik dengan sinkronisasi balik subset; API studio (HTTPS/localhost saja, endpoint metadata/IP privat diblokir, riwayat tanpa nilai Authorization); database lokal bertipe + query mirip SQL subset (**bukan SQLite**); plugin katalog lokal dengan allowlist izin yang berjalan di iframe sandbox tanpa allow-same-origin; security scanner pola (secret teredaksi) + profiler statis. Detail: `docs/PHASE4.md`. Iframe plugin dan request API nyata di perangkat: **BELUM DITES**.
- **Phase 5:** klien cloud GitHub — status workflow run + artifact APK repo publik (token opsional hanya sesi, tidak disimpan), snapshot backup workspace ber-checksum dengan pratinjau konflik restore, generator konfigurasi deployment (GitHub Pages/static hosting/checklist rilis Android), dan estimasi biaya/kuota dari angka pengguna sendiri (dilabeli estimasi, bukan tagihan). Detail: `docs/PHASE5-6.md`. Server cloud terhosting adalah kontrak di `docs/CLOUD-CONTRACT.md`: **BELUM DITES**, belum ada.
- **Phase 6:** marketplace **lokal** ekstensi/tema/template dengan kompatibilitas versi, izin, checksum integritas, install/enable/disable/remove (tema benar-benar mengubah aksen UI, template benar-benar ditambahkan, ekstensi terhubung plugin sandbox); komentar review berjangkar file+baris; bundle berbagi proyek dengan resolusi konflik punyaku/punya mereka per file; simulasi lokal protokol sinkronisasi (vector-clock-ish); URL privacy policy dapat dikonfigurasi di Pengaturan > Tentang. Detail: `docs/PHASE5-6.md`. Kolaborasi real-time adalah kontrak di `docs/COLLABORATION-CONTRACT.md`: **BELUM DITES**, butuh server.

### Scaffold native

- `crates/rscode-core`: validasi path, manifest proyek, recovery snapshot + checksum, unit test Rust.
- `src-tauri`: konfigurasi Tauri 2, command `validate_project_path`, ikon, capability dasar.
- Workflow GitHub Actions untuk debug APK arm64 sebagai artifact.

### Belum termasuk / fase berikutnya

Git remote/protokol asli, LSP/DAP asli, terminal shell Android asli, akses storage Android asli (SAF/app-private), AI project architect/workflow automation lanjutan, plugin WebAssembly, server cloud (workspace terhosting/remote terminal/build/emulator/akun/billing), marketplace jaringan, dan kolaborasi real-time belum terimplementasi — yang ada adalah klien/katalog lokal Phase 5/6 plus dokumen kontrak servernya. Jangan menganggap placeholder sebagai fitur.

## Arsitektur

```text
rscode/
├── src/                    React + TypeScript + CodeMirror 6
│   ├── ai/                 Elite-coding + providers/context/edits/debug Phase 3 + unit test
│   ├── components/         Editor dan panel AI
│   └── lib/                Filesystem virtual, preview, terminal virtual + tes
├── crates/rscode-core/     Rust core tanpa dependency eksternal (Phase 1)
├── src-tauri/              Shell Tauri 2 (Android/desktop)
├── docs/                   PRD ringkas, arsitektur, roadmap, AI elite-coding, keystore, build Android
├── scripts/                Script generate keystore milik pemilik
└── .github/workflows/      CI debug APK
```

## Jalankan frontend

Prasyarat: Node.js 24, npm.

```bash
npm ci
npm run dev
```

Buka URL Vite yang ditampilkan (default `http://localhost:5173`).

## Tes dan build frontend

```bash
npm test
npm run build
npm run preview
```

## Rust core

Prasyarat: Rust stable.

```bash
cargo test -p rscode-core
```

## Android debug APK

Baca `docs/ANDROID_BUILD.md`. Ringkasnya, dengan JDK 17, Android SDK/NDK, Rust Android target, dan environment `JAVA_HOME`/`ANDROID_HOME`/`NDK_HOME`:

```bash
npm run tauri android init
npm run tauri android build -- --debug --apk --target aarch64
```

Atau jalankan workflow **Android debug APK** di GitHub Actions dan unduh artifact-nya.

## Keystore

Repo/zip ini **tidak berisi keystore rilis, password, atau private key**, dan file keystore tidak boleh disebar. Debug APK memakai debug signing otomatis.

Untuk release, pemilik proyek membuat dan membackup keystore sendiri:

```bash
bash scripts/generate-keystore.sh
```

Baca `docs/KEYSTORE.md` sebelum membuat keystore.

## Keamanan

- API key AI hanya di `sessionStorage`, tidak di source/localStorage/ekspor/riwayat edit/log; teks error provider dibersihkan dari key sebelum ditampilkan.
- Preview memakai iframe sandbox tanpa `allow-same-origin`.
- Path proyek divalidasi di TypeScript dan Rust core.
- `.gitignore` mengecualikan keystore, `keystore.properties`, `.env`, `node_modules`, `dist`, dan target build.

## Laporan tahap Phase 1 (2026-12-30)

### Status

Phase 1 foundation + irisan MVP selesai di level source dan terverifikasi di frontend/Rust core. APK debug **belum berhasil diproduksi di VM pengembangan ini** karena resolusi dependency Gradle/Maven gagal (detail di “Belum pasti”); workflow GitHub Actions untuk membangun debug APK sudah disediakan sebagai jalur utama Android-only. Instalasi/smoke test di perangkat Android nyata: **BELUM DITES**.

### Diubah — daftar file dan lokasi

```text
.github/workflows/android-debug-apk.yml   CI debug APK arm64 + artifact
.gitignore                                eksklusi keystore/.env/build output
Cargo.lock                                lockfile Rust workspace
Cargo.toml                                workspace Rust (core + src-tauri)
README.md                                 dokumen ini
crates/rscode-core/Cargo.toml             crate Rust core
crates/rscode-core/src/lib.rs             path safety, manifest, recovery + unit test
docs/AI-ELITE-CODING.md                   integrasi elite-coding ke AI RScode
docs/ANDROID_BUILD.md                     build Android/Tauri/CI
docs/ARCHITECTURE.md                      analisis PRD + arsitektur final
docs/DEVELOPMENT-ANDROID-ONLY.md          workflow smartphone-only + troubleshooting
docs/KEYSTORE.md                          keystore rilis milik pemilik
docs/PRD.md                               ringkasan PRD + roadmap
docs/ROADMAP.md                           tahapan + gate per fase
index.html                                entry HTML Vite
keystore.properties.example               contoh konfigurasi signing (placeholder)
package-lock.json                         lockfile npm
package.json                              dependency versi exact + scripts
scripts/generate-keystore.sh              script keytool milik pemilik
src-tauri/Cargo.toml                      crate shell Tauri 2
src-tauri/build.rs                        build script Tauri
src-tauri/capabilities/default.json       capability dasar Tauri
src-tauri/icons/icon.png                  ikon aplikasi 512x512
src-tauri/src/lib.rs                      command validate_project_path + entry mobile
src-tauri/src/main.rs                     entry desktop
src-tauri/tauri.conf.json                 konfigurasi Tauri/Android
src/App.tsx                               komposisi UI, autosave/recovery, impor/ekspor
src/ai/eliteCoding.ts                     workflow elite-coding RScode
src/ai/eliteCoding.test.ts                unit test dispatch/prompt elite-coding
src/components/AiPanel.tsx                panel AI + selector tugas + G1-G7
src/components/CodeEditor.tsx             editor CodeMirror 6
src/lib/fs.ts                             filesystem virtual + validasi path
src/lib/fs.test.ts                        unit test filesystem
src/lib/preview.ts                        penyusun preview HTML/CSS/JS
src/lib/preview-terminal.test.ts          unit test preview + terminal virtual
src/lib/terminal.ts                       terminal virtual allowlist
src/main.tsx                              entry React
src/styles.css                            UI mobile-first
src/vite-env.d.ts                         tipe Vite client
tsconfig.json                             konfigurasi TypeScript
vite.config.ts                            konfigurasi Vite/Vitest
```

Folder hasil generate yang **tidak** termasuk source zip: `node_modules/`, `dist/`, `target/`, `src-tauri/gen/` (proyek Android hasil `tauri android init`, dibuat ulang oleh perintah/CI), dan `.git/`.

### Jalankan — dependency dan perintah

Frontend (Node.js 24 + npm):

```bash
npm ci
npm test
npm run build
npm run dev
```

Rust core (Rust stable):

```bash
cargo test -p rscode-core
```

Android debug APK lewat GitHub Actions (jalur smartphone-only):

1. Push repo ini ke GitHub dari browser/Termux di smartphone.
2. Buka tab **Actions** → workflow **Android debug APK** → **Run workflow**.
3. Setelah selesai, unduh artifact `rscode-debug-apk` dari halaman run.
4. Ekstrak `rscode-debug.apk`, lalu instal di Android (izinkan instal dari browser/file manager bila diminta).
5. Smoke test: buka RScode, edit file, tutup/buka lagi untuk cek autosave, buka Preview, Terminal, dan panel AI.

Detail lengkap + troubleshooting: `docs/DEVELOPMENT-ANDROID-ONLY.md` dan `docs/ANDROID_BUILD.md`.

### Cara tes — hasil nyata

Dijalankan 2026-12-29/30 di VM pengembangan (Node v24.22.1, npm 10.9.4, cargo/rustc 1.101.0, Temurin JDK 17.0.21.1+2):

- `npm test` — **18 tests passed** (3 file): filesystem 6, preview+terminal 3, elite-coding 9.
- `npm run build` — lulus TypeScript + Vite 8.4.6, 53 modules; JS 989.86 kB (gzip 338.78 kB), CSS 5.02 kB (gzip 1.74 kB). Warning chunk >500 kB masih ada.
- `cargo test -p rscode-core` — **4 tests passed**: path unicode nested, penolakan path kosong/absolut/traversal, manifest nested + duplikat, recovery melewati snapshot rusak.
- Kompilasi Rust untuk Android arm64 berhasil: `target/aarch64-linux-android/debug/librscode_lib.so` terbentuk saat percobaan `tauri android build`.
- Grep referensi IDE lain di source/docs: tidak ditemukan. RScode berdiri sendiri; library open-source hanya dependency.
- Cek file terlarang di source: tidak ada `*.jks`, `*.keystore`, `keystore.properties`, atau `.env`.

### Gerbang evaluasi G1-G7

| Gerbang | Hasil | Bukti |
|---|---|---|
| G1 Kompilasi/parse | Lulus sebagian | TypeScript/Vite build lulus; Rust core + library Android arm64 terkompilasi; Gradle assemble APK gagal di resolusi dependency. |
| G2 Tes | Lulus | `npm test` 18/18; `cargo test -p rscode-core` 4/4. |
| G3 Logika | Lulus untuk scope Phase 1 | Unit test sukses/gagal/edge: path kosong, traversal, duplikat, unicode, nested, snapshot rusak, dispatch elite-coding unknown/empty, konteks kosong. |
| G4 Keamanan | Lulus untuk scope Phase 1 | API key hanya `sessionStorage`; preview sandbox tanpa `allow-same-origin`; validasi path TS+Rust; tidak ada keystore/password/private key di source/zip. |
| G5 Kelengkapan scope | Lulus untuk Phase 1 | Fitur fase berikutnya terdokumentasi di `docs/ROADMAP.md`, tidak dihapus dari PRD. |
| G6 Kebersihan | Lulus | Zip tanpa `node_modules`, `dist`, `target`, `.git`, `src-tauri/gen`, APK, atau rahasia. |
| G7 Dokumentasi | Lulus | README ini + `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/DEVELOPMENT-ANDROID-ONLY.md`, `docs/AI-ELITE-CODING.md`, `docs/KEYSTORE.md`, `docs/ANDROID_BUILD.md`. |

### Belum pasti

- **APK debug dari VM ini: BELUM BERHASIL.** Toolchain user-space berhasil dipasang (JDK 17, Android SDK/NDK, Rust + target `aarch64-linux-android`) dan library Rust Android terkompilasi, tetapi tahap Gradle `assembleDebug` gagal karena dependency Maven/Kotlin tidak dapat diresolusi dari jaringan VM ini. Error nyata terakhir:

  ```text
  Execution failed for task ':buildSrc:compileKotlin'
  > Could not resolve all files for configuration ':buildSrc:kotlinBuildToolsApiClasspath'.
     > Could not find org.jetbrains.kotlin:kotlin-build-tools-compat:2.3.20.
     > Could not find org.jetbrains.kotlin:kotlin-build-tools-impl:2.3.20.
  BUILD FAILED
  ```

  Jalur yang disiapkan: workflow `.github/workflows/android-debug-apk.yml` membangun debug APK di GitHub Actions dan mengunggahnya sebagai artifact. Workflow itu sendiri **BELUM DITES** sampai benar-benar dijalankan di GitHub.
- Instalasi dan smoke test di perangkat Android nyata: **BELUM DITES**.
- Keystore rilis: sengaja **tidak dibuat** di repo/zip dan tidak boleh disebar. Pemilik membuat + membackup sendiri dengan `scripts/generate-keystore.sh`; baca `docs/KEYSTORE.md`.
- `npm audit` tidak selesai karena registry mengembalikan `403 Forbidden`/`policy_denied`; itu bukan hasil audit kerentanan.
- Chunk JS >500 kB: code-splitting belum dikerjakan.
- Filesystem Phase 1 masih virtual di `localStorage`, terminal masih virtual, AI masih chat provider (belum agent multi-file). Git/LSP/DAP/cloud/marketplace/kolaborasi adalah fase roadmap berikutnya, bukan fitur yang sudah jalan.
