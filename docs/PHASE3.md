# Phase 3 — AI Engine (increment lokal)

Increment ini mengimplementasikan irisan Phase 3 di level source frontend:
multi-provider gateway + fallback, streaming, context engine, edit
multi-file dengan approval/rollback, dan AI debugging dari stack trace.
Bukan seluruh PRD Phase 3: AI project architect dan workflow automation
lanjutan belum dikerjakan, dan provider nyata di perangkat **BELUM DITES**.

## Yang diimplementasikan

### 1. Multi-provider gateway — `src/ai/providers.ts`

- Preset OpenAI-compatible: OpenAI, OpenRouter, Groq, DeepSeek, Ollama
  lokal/LAN, dan Custom (base URL + model bebas). Provider dengan protokol
  native berbeda hanya bekerja bila menyediakan endpoint OpenAI-compatible.
- Daftar provider berurutan = urutan fallback. Router mencoba provider
  berikutnya hanya pada error retryable (HTTP 408/409/425/429/5xx, kegagalan
  jaringan, respons kosong/tidak terbaca). Error 400/401/403/404 dan
  konfigurasi invalid berhenti dan dilaporkan apa adanya.
- Request builder (key hanya di header `Authorization`, tidak pernah di body),
  response parser (konten string maupun multipart), parser SSE murni
  (`parseSseEvents`: delta, usage akhir, `[DONE]`, komentar/keep-alive, JSON
  rusak menjadi error event), streaming via `fetch` reader + `onDelta`.
- Usage/token tracking per provider per sesi; memakai usage provider bila
  dilaporkan, selain itu estimasi lokal ~4 karakter/token yang selalu
  dilabeli estimasi.
- Cancellation via `AbortSignal` (tombol Batalkan + timeout 120 detik).
  Pembatalan tidak pernah memicu fallback. Bila streaming sudah menampilkan
  jawaban parsial lalu putus, fallback tidak dijalankan agar output tidak
  duplikat; kegagalan dilaporkan.
- `fetch` dapat diinjeksi sehingga router/fallback/streaming teruji unit
  tanpa provider nyata.

### 2. Context engine — `src/ai/context.ts`

- Index codebase terbatas di memori (tanpa indexing background agresif):
  path, bahasa, ukuran, jumlah baris, simbol via regex
  (function/class/interface/type/enum/const-arrow, Rust fn/struct/enum/trait,
  Kotlin fun/class/object, Python def/class). Batas default 500 file,
  200.000 karakter/file, 100 simbol/file.
- File rahasia (`.env*`, `*.keystore`, `*.jks`, `*.pem`, `*.key`,
  `id_rsa*`, `credentials*`, `*secret*`, `keystore.properties`, `.git/`,
  `.ssh/`, dll), file biner (ekstensi biner atau mengandung NUL), dan file
  terlalu besar dikecualikan dengan alasan tercatat dan tidak pernah masuk
  konteks.
- Pemilihan konteks berdasarkan relevansi query (path/simbol/isi, file aktif
  di-boost) dengan budget karakter keras (8k/24k/48k, header termasuk).
  Konteks dibingkai sebagai DATA, bukan instruksi, untuk mengurangi prompt
  injection dari isi file proyek.
- UI menampilkan statistik index dan perkiraan snippet/karakter untuk prompt
  saat ini.

### 3. Edit multi-file dengan approval — `src/ai/edits.ts`

- Format proposal JSON terstruktur: `{summary, changes:[{action:
  create|modify|delete, path, content (isi lengkap), baseContent?}]}`.
  Parser menerima JSON mentah, blok ```json dari jawaban AI, atau objek.
  System prompt elite-coding kini menyertakan instruksi format ini.
- Validasi: JSON invalid, action invalid, path traversal/absolut, path
  duplikat, file rahasia, konten hilang/terlalu besar (>500k), >50 perubahan,
  collision `create` pada file yang ada, `modify`/`delete` file tidak ada,
  stale `baseContent` tidak cocok, dan `modify` no-op semuanya ditolak
  dengan daftar masalah yang jelas.
- Diff per file memakai `diffText` dari Git lokal Phase 2.
- UI: tempel proposal atau ambil dari jawaban AI terakhir, tinjau diff,
  setujui/tolak per file, terapkan subset yang disetujui secara atomik
  (satu perubahan invalid = tidak ada yang berubah), tolak proposal.
- Riwayat apply/reject tersimpan lokal (maks 20, snapshot sebelum/sesudah
  per file, tanpa API key) dengan rollback ke snapshot pra-apply. Rollback
  menolak bila file sudah diedit manual sejak apply, kecuali rollback paksa
  eksplisit. Hasil apply/rollback masuk state proyek App dan ikut autosave.
- Tidak ada edit AI yang diterapkan otomatis.

### 4. AI debugging — `src/ai/debug.ts`

- Parser error/stack trace tempelan: JavaScript runtime, diagnostik
  TypeScript (`file(line,col): error TSxxxx`), Rust compiler/panic
  (`error[E....]`, `--> file:line:col`, `panicked at`), Gradle/Kotlin
  (`e: file://...`, `FAILURE:`, `Execution failed for task`,
  `Could not resolve ...`). Menghasilkan jenis, pesan, frame
  file/baris/kolom/fungsi, frame proyek utama, dan petunjuk awal.
- Input dibatasi 100.000 karakter dan 50 frame; baris sangat panjang tidak
  membuat regex backtracking (ditemukan dan diperbaiki lewat tes edge).
- Prompt rencana debug elite-coding: reproduksi → hipotesis akar masalah
  terurut dengan bukti → perbaikan minimal (proposal JSON bila ubah file) →
  verifikasi sukses/gagal/edge dengan **BELUM DITES** → risiko regresi dan
  rollback. Tidak ada eksekusi otomatis; menjalankan ulang tes/build selalu
  butuh persetujuan pengguna.

### 5. UI — `src/components/AiPanel.tsx` + wiring `src/App.tsx`

- Kartu provider dapat ditambah dari preset, diurutkan naik/turun (urutan
  fallback), dihapus; validasi per provider ditampilkan. Konfigurasi Phase 1
  (base URL/model/key tunggal) dimigrasi sekali ke daftar provider.
- Toggle streaming dan konteks, pilihan budget, statistik index, usage sesi,
  selector tipe tugas elite-coding + modul + gerbang G1-G7 tetap bekerja.
- Tab Chat / Edit Multi-File / Debug Error. Chat menampilkan provider/model
  yang menjawab, status streaming, token, dan catatan fallback.
- `App.tsx` menerapkan hasil edit/rollback ke state proyek (folder induk
  dibuat, tab file terhapus dibersihkan, autosave berjalan seperti biasa).

## Keamanan API key

- API key hanya disimpan di `sessionStorage` tab (daftar provider) dan
  memori. Tidak pernah ke `localStorage`, ekspor proyek JSON, riwayat edit,
  usage snapshot, atau log.
- Base URL harus `https` (http hanya localhost) agar key tidak dikirim
  plaintext; URL berkredensial ditolak.
- Teks error provider dibersihkan dari key terkonfigurasi dan pola
  `Bearer ...`/`sk-...` sebelum ditampilkan.
- Konteks dan proposal menolak file rahasia (`.env`, keystore, private key).

## Tes (2026-12-30)

- `npm test` — **94/94 lulus** (15 file). Tes baru Phase 3: 37
  (`providers` 15, `context` 7, `edits` 9, `debug` 6) mencakup
  sukses/gagal/edge: fallback retryable vs non-retryable, streaming SSE
  lintas chunk, pembatalan, redaksi key, eksklusi rahasia/biner/besar,
  budget konteks, traversal/collision/stale/atomik/rollback, dan parsing
  JS/TS/Rust/Gradle-Kotlin termasuk input raksasa.
- `npm run build` — lulus (TypeScript + Vite; warning chunk >500 kB lama
  masih ada).
- Tidak ada dependency baru.

## Gate Phase 3 — status jujur

Gate roadmap: "AI dapat mengubah proyek contoh melalui approval, perubahan
dapat ditolak/di-rollback, API key tidak bocor ke log/ekspor, dan kegagalan
provider ditangani jelas."

- [x] Mengubah proyek melalui approval, tolak, dan rollback — teruji unit
  (apply subset atomik, reject, rollback, konflik edit manual) dan terhubung
  ke UI/state proyek/autosave.
- [x] API key tidak bocor — hanya sessionStorage; redaksi error teruji;
  riwayat/usage/ekspor tidak memuat key.
- [x] Kegagalan provider ditangani jelas — fallback retryable, berhenti pada
  non-retryable, pembatalan, semua-provider-gagal dilaporkan; teruji dengan
  fetch injeksi.
- [ ] Provider AI nyata (termasuk streaming) dengan key pengguna di
  perangkat Android: **BELUM DITES**. Parser/router teruji dengan respons
  tiruan; perilaku tiap provider nyata (CORS, format usage, chunk SSE) baru
  terbukti setelah dijalankan dengan key pengguna.
- [ ] AI project architect dan workflow automation lanjutan: belum
  dikerjakan (tetap di roadmap Phase 3, tidak dihapus).
- [ ] Uji perangkat Android nyata: **BELUM DITES** (sama seperti fase
  sebelumnya).

Cara tes manual di HP setelah APK tersedia: isi dua provider (satu sengaja
salah model untuk melihat error non-retryable; satu dengan base URL tak
terjangkau untuk melihat fallback), kirim prompt dengan streaming on/off,
minta AI mengubah dua file lalu setujui satu saja di tab Edit, rollback dari
riwayat, dan tempel stack trace contoh di tab Debug.
