# Phase 4 — Advanced Development (increment lokal)

Increment ini mengimplementasikan irisan Phase 4 di level source frontend:
diagnostics heuristik, visual builder, API studio, database lokal, plugin
sandbox, dan security scanner/profiler. Bukan seluruh PRD Phase 4: LSP/DAP
asli, plugin WebAssembly, dan marketplace belum dikerjakan, dan perilaku
di perangkat Android nyata **BELUM DITES**.

Semua panel dapat dibuka dari tab **Lainnya** atau command palette
(`Ctrl+K`). Tidak ada dependency baru.

## 1. Diagnostics & simbol — `src/lib/diagnostics.ts`

- Analisis heuristik di browser untuk JS/TS/JSON/CSS/HTML/Rust/Python:
  keseimbangan kurung (dengan posisi), string tidak ditutup, error parse
  JSON dengan baris/kolom, duplikat deklarasi (heuristik), tag HTML tidak
  seimbang, penanda TODO/FIXME.
- Outline simbol per file (function/class/variable/interface/type/enum,
  Rust fn/struct/enum/trait, Python def/class, export).
- Go-to-definition = pencarian deklarasi berdasarkan nama simbol di
  seluruh proyek. Rename lintas file dengan preview jumlah per file dan
  konfirmasi; kemunculan di dalam string/komentar tidak diubah.
- **Bukan LSP**: tidak ada server bahasa, hover, references semantik, code
  action, formatting, atau type checking. False positive/negative mungkin.

## 2. Visual builder — `src/lib/visual.ts`

- Model halaman berisi blok heading/text/button/image/input/list dengan
  properti dan style terbatas (warna, latar, ukuran font, rata teks,
  padding, radius). Nilai CSS divalidasi allowlist; `javascript:` ditolak.
- Generate deterministik `visual/index.html`, `visual/style.css`,
  `visual/main.js`; teks/atribut di-escape. Menerapkan ke proyek meminta
  konfirmasi dan menyebut file yang ditimpa.
- Sinkronisasi balik: HTML hasil generate (dan subset polos
  h1-h3/p/button/img/input/ul) dapat dibaca kembali menjadi blok,
  termasuk style dari CSS hasil generate. HTML sembarang tidak round-trip.

## 3. API studio — `src/lib/apiStudio.ts`

- Request builder: method, URL, header, body, timeout; substitusi
  variabel environment `{{NAMA}}` di URL/header/body.
- Keamanan: hanya HTTPS atau HTTP ke localhost/127.0.0.1/[::1]; endpoint
  metadata cloud (`169.254.169.254`, `metadata.google.internal`) dan IP
  privat/link-local diblokir; kredensial di URL ditolak; batas ukuran
  request 100k karakter, respons dipotong pada 50k karakter.
- Riwayat request tidak menyimpan nilai `Authorization`/API key/cookie
  (diganti penanda tersembunyi). `fetch` diinjeksi untuk unit test.
- Request nyata tunduk pada CORS server tujuan dan **BELUM DITES** di
  perangkat.

## 4. Database lokal — `src/lib/database.ts`

- Tabel bertipe (text/number/boolean) persisten di `localStorage`
  (`rscode.database.v1`), impor/ekspor JSON tervalidasi.
- Bahasa query mirip SQL subset: `CREATE TABLE`, `SELECT ... FROM ...
  [WHERE kolom op nilai [AND ...]] [ORDER BY ...] [LIMIT n]` (termasuk
  `LIKE` dan `NULL`), `INSERT`, `UPDATE`, `DELETE`. Nilai tipe salah,
  tabel/kolom tidak dikenal, dan sintaks di luar subset menghasilkan
  error jelas; database asal tidak dimutasi.
- **Bukan SQLite**: tanpa JOIN, GROUP BY, subquery, transaksi, indeks,
  atau file database. Batas 50 tabel, 10.000 baris/tabel.

## 5. Plugin — `src/lib/plugins.ts`

- Manifest tervalidasi: id slug, nama, versi semver sederhana, izin dari
  allowlist saja (`read-file-names`, `notify`); izin lain ditolak.
- Katalog lokal bawaan (2 plugin contoh) + pasang dari katalog JSON lokal;
  install/enable/disable/remove persisten di `localStorage`. Pemasangan
  meminta konfirmasi izin.
- Eksekusi di iframe `sandbox="allow-scripts"` **tanpa**
  `allow-same-origin` (origin opak): plugin tidak dapat mengakses DOM
  aplikasi, localStorage, atau isi file. Bridge `postMessage` hanya
  menghormati method sesuai izin yang diberikan (`getFileNames`,
  `notify`), dan host memeriksa `event.source` adalah iframe plugin aktif
  (origin sandbox adalah `"null"`, jadi identitas source + allowlist izin
  adalah gerbangnya).
- Bukan runtime WebAssembly, belum ada marketplace/penandatanganan.
  Perilaku iframe di perangkat Android **BELUM DITES**.

## 6. Security scanner & profiler — `src/lib/security.ts`

- Pemindaian pola: secret tertulis langsung (AWS key, token GitHub,
  `sk-…`, private key, penetapan apiKey/password/token) dengan nilai
  **selalu disembunyikan** di temuan, `eval`/`new Function`,
  `innerHTML`/`document.write`/`dangerouslySetInnerHTML`, URL `http://`
  non-localhost, TODO/FIXME. Diurutkan berdasarkan severity.
- Profiler statis: jumlah file/byte/baris, file terbesar, rincian per
  ekstensi, estimasi bundle web + gzip kasar, peringatan file besar,
  baris sangat panjang, dan regex berisiko catastrophic backtracking
  (kuantifier bersarang).
- Heuristik pola, bukan SAST dan bukan jaminan keamanan; kode tidak
  dijalankan oleh profiler.

## Belum termasuk / BELUM DITES

- LSP asli (hover, references semantik, code actions, formatting),
  DAP debugger, plugin WebAssembly, marketplace plugin/tema/template
  (Phase 6), database SQLite/server sungguhan.
- Uji perangkat Android nyata untuk semua panel Phase 4, termasuk iframe
  plugin, request API nyata, dan persistensi localStorage setelah
  aplikasi ditutup/dibuka: **BELUM DITES**.

## Gate increment ini

- [x] `npm test` lolos (138/138, 2026-12-30; 44 tes baru Phase 4:
  diagnostics/visual/apiStudio/database/plugins/security,
  sukses/gagal/edge).
- [x] `npm run build` lolos (2026-12-30; peringatan chunk >500 kB masih ada).
- [x] Batas dukungan tertulis per modul di atas dan di UI.
- [ ] Uji perangkat Android nyata: **BELUM DITES** — gate Phase 4 penuh
  belum lolos sampai itu selesai, dan LSP/DAP/WASM tetap pekerjaan lanjutan.
