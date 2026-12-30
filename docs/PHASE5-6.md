# Phase 5 Cloud + Phase 6 Ecosystem (increment lokal)

Increment ini mengimplementasikan irisan Phase 5 dan Phase 6 di level
source frontend: klien GitHub Actions, snapshot backup, konfigurasi
deployment, estimasi biaya, marketplace lokal, komentar review, bundle
berbagi, dan simulasi protokol sinkronisasi. **Tidak ada server RScode**:
workspace terhosting, remote terminal/build/emulator, akun, billing,
marketplace jaringan, dan kolaborasi real-time adalah kontrak tertulis
(`docs/CLOUD-CONTRACT.md`, `docs/COLLABORATION-CONTRACT.md`) dan
**BELUM DITES**. Perilaku di perangkat Android nyata juga **BELUM DITES**.

Semua panel dapat dibuka dari tab **Lainnya** atau command palette
(`Ctrl+K`): "Cloud & Remote Build" dan "Marketplace & Kolaborasi".
Tidak ada dependency baru.

## Phase 5 — `src/lib/cloud.ts` + panel Cloud

### Klien GitHub sync/build

- Parse/validasi `owner/repo`, URL `https://github.com/owner/repo(.git)`,
  `git@github.com:owner/repo.git`, dan nama branch (aturan git check-ref
  yang relevan: tanpa `..`, spasi, karakter terlarang, `.lock`, dsb.).
- Pembangun URL API repo/contents (path ter-encode, traversal ditolak),
  workflow runs, artifacts per run, dan halaman web repo/actions/branch.
- `listWorkflowRuns` / `listRunArtifacts` dengan `fetch` terinjeksi
  (teruji unit tanpa jaringan). Repo publik tidak butuh token. Token
  opsional hanya menjadi header `Authorization` untuk permintaan itu:
  tidak disimpan ke storage, tidak masuk URL/log, dan diredaksi dari pesan
  error. Di UI token hanya hidup di state panel sesi itu.
- Ringkasan run (sukses/gagal/berjalan/tingkat sukses), pemilihan run
  Android APK terakhir, dan panduan unduh artifact (halaman run, ukuran,
  kedaluwarsa, langkah instal). Panel punya tombol refresh.

### Snapshot backup workspace

- Ekspor bundle JSON: file proyek + pengaturan + state Git lokal +
  template, dengan `kind`, `schemaVersion: 1`, `createdAt`, dan checksum
  FNV-1a atas payload kanonis (integritas, bukan kriptografi/tanda tangan).
- Impor memvalidasi skema/proyek/Git/template dan menolak checksum yang
  tidak cocok. Sebelum restore, UI menampilkan pratinjau konflik: file
  baru/ditimp/hilang/sama, perubahan pengaturan dan state Git. Restore
  hanya berjalan setelah konfirmasi eksplisit.

### Deployment + transparansi biaya

- Generator konfigurasi: workflow GitHub Pages (ditulis ke
  `deploy/github-pages.workflow.yml` dengan instruksi salin manual ke
  `.github/workflows/` — RScode tidak menulis diam-diam ke workflow repo
  pengguna), `netlify.toml`, `vercel.json`, checklist rilis Android yang
  menautkan `docs/PLAYSTORE-RELEASE.md`, dan README deployment.
  Menulis ke proyek meminta konfirmasi dan menyebut file yang ditimpa.
- Model biaya/kuota dari angka yang dimasukkan pengguna sendiri: menit
  GitHub Actions vs kuota termasuk plan, storage, dan biaya provider AI.
  Selalu dilabeli **estimasi, bukan tagihan/kuota resmi**; harga plan
  tidak dikarang oleh aplikasi.

### Kontrak server

- `docs/CLOUD-CONTRACT.md`: endpoint workspace/file/exec/terminal/build/
  emulator/kuota/billing, autentikasi, isolasi sandbox, batas resource,
  dan daftar tes yang wajib hijau sebelum fitur terhosting boleh diklaim.
  Status: butuh server, **BELUM DITES**.

## Phase 6 — `src/lib/ecosystem.ts` + panel Marketplace & Kolaborasi

### Marketplace lokal

- Katalog bawaan ekstensi/tema/template dengan versi, author,
  `minAppVersion` (kompatibilitas semver terhadap versi aplikasi),
  izin dari allowlist, dan checksum integritas yang divalidasi sebelum
  pemasangan (entri yang diubah diam-diam ditolak).
- State machine install → enable/disable → remove persisten di
  `localStorage` (`rscode.marketplace.v1`), transisi tidak valid ditolak,
  pencarian + filter jenis. Pemasangan meminta konfirmasi izin.
- Ekstensi terhubung ke plugin sandbox Phase 4 (install/enable/disable/
  remove ikut menyinkronkan store plugin). Template benar-benar
  ditambahkan ke proyek (folder baru, tanpa menimpa). Tema benar-benar
  diterapkan: id tema terpilih + warna aksen tersimpan di pengaturan dan
  dipakai sebagai CSS variable `--rscode-accent` untuk tombol/elemen
  aktif; menonaktifkan/menghapus tema aktif mengembalikan aksen default.
- Belum ada: server marketplace, penandatanganan publisher, pembayaran,
  update otomatis. **BELUM DITES** di perangkat.

### Kolaborasi fondasi

- Bundle berbagi proyek: ekspor JSON berisi proyek + komentar, author,
  `exportedAt`, checksum; impor memvalidasi dan mendeteksi konflik
  (path sama isi berbeda), file baru, file sama, file hanya-milikku.
  Setiap konflik wajib dipilih **punyaku/punya mereka** per file sebelum
  penggabungan; komentar bundle ikut digabung tanpa duplikat.
- Komentar review tersimpan per proyek (`rscode.comments.v1`) dengan
  jangkar file+baris, author, tambah/resolve/buka lagi/hapus.
- Tipe protokol sinkronisasi (`file-upsert`/`file-delete`/`comment-add`
  dengan version vector per aktor) + reducer murni teruji: versi
  mendominasi diterapkan, duplikat/lama diabaikan, edit bersamaan file
  sama menjadi konflik dan isi lokal dipertahankan. Panel menyediakan
  simulasi lokal dua aktor (file berbeda tergabung, file sama konflik)
  yang tidak mengubah proyek asli.
- Real-time multi-pengguna, presence, izin tim, shared AI session:
  kontrak di `docs/COLLABORATION-CONTRACT.md`, butuh server, **BELUM DITES**.

### Privacy policy (syarat Play)

- Pengaturan > Tentang: URL privacy policy dapat dikonfigurasi, default
  kosong dengan peringatan bahwa Google Play mewajibkan URL https publik
  yang tertaut di listing dan di dalam aplikasi (lihat
  `docs/PLAYSTORE-RELEASE.md`). URL http/berkredensial/rusak ditolak;
  URL valid ditampilkan sebagai tautan di dalam aplikasi. Isi draft ada
  di `docs/PRIVACY-POLICY-DRAFT.md`; menerbitkannya di domain pemilik dan
  mengisi URL-nya adalah langkah pemilik sebelum rilis.

## Belum termasuk / BELUM DITES

- Server cloud apa pun: workspace terhosting, remote terminal/execution/
  build/debug/emulator, artifact storage server, akun, billing/kuota
  resmi, sync server-side.
- Marketplace jaringan, penandatanganan, pembayaran; kolaborasi
  real-time, presence, izin tim, shared AI session.
- Request GitHub API nyata dari perangkat Android (CORS/rate limit/token
  repo privat), unduh + instal artifact APK dari panel, persistensi
  marketplace/komentar setelah aplikasi ditutup/dibuka: **BELUM DITES**.

## Gate increment ini

- [x] `npm test` lolos (163/163, 2026-12-30; 25 tes baru Phase 5/6:
  cloud 13 + ecosystem 12, sukses/gagal/edge; pengaturan privacy/tema
  tercakup di tes settings yang diperbarui).
- [x] `npm run build` lolos (2026-12-30; peringatan chunk >500 kB masih ada).
- [x] Batas dukungan tertulis per modul di atas, di UI, dan di kedua
  dokumen kontrak; bagian server/akun/billing dilabeli BELUM DITES,
  tidak dipalsukan.
- [ ] Uji perangkat Android nyata + server cloud/kolaborasi:
  **BELUM DITES** — gate Phase 5 dan Phase 6 penuh belum lolos sampai
  kontrak server dibangun dan daftar tes di dokumen kontrak hijau.
