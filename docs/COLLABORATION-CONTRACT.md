# Kontrak Kolaborasi Real-Time RScode — BELUM DITES (butuh server)

Status: **kontrak tertulis saja. Server kolaborasi belum ada, belum
dibangun, dan belum dites.** Yang sudah berjalan lokal (Phase 6,
`src/lib/ecosystem.ts`): bundle berbagi file dengan resolusi konflik
mine/theirs, komentar review berjangkar file+baris, dan reducer murni
simulasi pesan sinkronisasi (vector-clock-ish) yang teruji unit. Tidak ada
koneksi ke pengguna lain dari aplikasi saat ini.

## Model yang sudah ada di klien (dan harus dipertahankan server)

- Pesan sinkronisasi bertipe: `file-upsert`, `file-delete`, `comment-add`,
  masing-masing membawa `actorId` dan version vector per file.
- Aturan reducer: versi yang mendominasi diterapkan; versi lama/duplikat
  diabaikan; edit bersamaan (concurrent) pada file yang sama dengan isi
  berbeda adalah **konflik** — isi lokal dipertahankan dan pengguna
  memilih, tidak pernah ditimpa diam-diam.
- Komentar review: `id`, `path`, `line`, `author`, `body`, `createdAt`,
  `resolved`. Bundle berbagi membawa author + `exportedAt` + checksum.

## Yang harus disediakan server

### Transport & presence

- WebSocket per workspace: `WS /v1/workspaces/{id}/collab` dengan
  autentikasi token sesi (lihat `docs/CLOUD-CONTRACT.md`), heartbeat,
  reconnect dengan pengiriman ulang pesan yang terlewat berdasarkan
  version vector klien.
- Presence: siapa yang online, file/baris kursor yang sedang dilihat
  (opsional, bisa dimatikan pengguna). Presence tidak disimpan permanen.
- Urutan pesan per workspace dijamin server (sequence number monoton),
  tetapi keputusan konflik tetap memakai version vector, bukan
  last-writer-wins diam-diam.

### Izin tim

- Peran `owner` / `editor` / `viewer` per workspace; viewer tidak bisa
  mengirim `file-upsert`/`file-delete`; hanya owner mengelola anggota.
- Undangan lewat tautan berumur pendek yang bisa dicabut; menerima
  undangan butuh login. Mengeluarkan anggota langsung memutus sesinya.
- Code review: komentar bisa di-resolve oleh penulis/owner/editor;
  perubahan terstruktur (proposal edit) butuh persetujuan editor lain
  sebelum diterapkan bila workspace mengaktifkan mode review.

### Shared AI session

- Sesi AI bersama hanya bila semua peserta menyetujui; API key tetap milik
  masing-masing peserta dan tidak pernah dibagikan ke peserta lain/server
  dalam plaintext. Konteks yang dikirim ke provider terlihat oleh peserta
  sesi sebelum dikirim.

### Konsistensi & pemulihan

- Server menyimpan log pesan + snapshot berkala; klien yang offline
  mengantre edit lokal dan menyinkronkan saat online, konflik concurrent
  diselesaikan dengan pilihan pengguna seperti pada impor bundle.
- Batas ukuran pesan/file, rate limit per aktor, dan validasi path yang
  sama dengan klien (anti-traversal) ditegakkan ulang di server.

## Yang harus dites sebelum gate Phase 6 penuh lolos

- [ ] Dua perangkat/akun nyata mengedit workspace yang sama: edit file
  berbeda tergabung, edit file sama bersamaan memunculkan konflik yang
  bisa dipilih, tidak ada data hilang.
- [ ] Viewer tidak bisa mengubah file; anggota yang dikeluarkan langsung
  kehilangan akses; undangan kedaluwarsa/dicabut ditolak.
- [ ] Offline → online: antrean edit tersinkron tanpa duplikasi.
- [ ] Komentar/presence/shared AI session sesuai izin di atas.
- [ ] Semua di perangkat Android nyata: **BELUM DITES**.

Sampai daftar itu hijau, yang boleh diklaim hanyalah kolaborasi berbasis
bundle file + komentar lokal + simulasi protokol Phase 6.
