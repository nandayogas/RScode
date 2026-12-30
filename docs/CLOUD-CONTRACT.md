# Kontrak Server Cloud RScode — BELUM DITES (butuh server)

Status: **kontrak tertulis saja. Server ini belum ada, belum dibangun, dan
belum dites.** Panel Cloud Phase 5 (`src/lib/cloud.ts`) hanya memakai GitHub
API publik + file lokal; tidak ada endpoint di dokumen ini yang dipanggil
aplikasi saat ini, dan aplikasi tidak berpura-pura terhubung ke server.

Dokumen ini adalah syarat yang harus dipenuhi sebelum fitur cloud
terhosting (workspace, remote terminal/build/debug/emulator, artifact
storage, akun, billing) boleh diklaim ada di UI/README.

## Prinsip

- Isolasi per pengguna/proyek: satu workspace tidak bisa membaca file,
  proses, jaringan, atau secret workspace lain.
- Semua eksekusi kode pengguna berjalan di sandbox sekali pakai dengan
  batas CPU/RAM/disk/waktu/jaringan yang ditegakkan server, bukan klien.
- Biaya dan kuota transparan: pengguna melihat pemakaian dan batas sebelum
  kena tagihan; estimasi klien Phase 5 bukan pengganti metering server.
- Secret (token GitHub, API key AI, keystore) tidak pernah disimpan server
  dalam bentuk plaintext; keystore rilis tidak pernah diunggah.
- Data pengguna bisa diekspor (format snapshot Phase 5) dan dihapus penuh.

## Autentikasi & otorisasi

- Login: OAuth/OIDC (mis. GitHub) atau email + passkey; sesi berupa token
  berumur pendek + refresh token yang bisa dicabut per perangkat.
- Setiap request membawa `Authorization: Bearer <token>`; server memeriksa
  kepemilikan workspace pada setiap endpoint (bukan hanya saat login).
- Peran per workspace: `owner`, `editor`, `viewer`. Hanya owner yang bisa
  menghapus workspace, mengelola anggota, dan melihat billing.
- Token GitHub pengguna (bila fitur sync server-side dibuat) disimpan
  terenkripsi per pengguna dengan scope minimum, tidak pernah masuk log.

## Endpoint (usulan, versi /v1)

### Workspace & file

| Method | Path | Fungsi |
|---|---|---|
| `POST` | `/v1/workspaces` | Buat workspace terisolasi dari template/snapshot |
| `GET` | `/v1/workspaces` | Daftar workspace milik/anggota pengguna |
| `GET` | `/v1/workspaces/{id}` | Metadata + kuota + pemakaian |
| `DELETE` | `/v1/workspaces/{id}` | Hapus workspace + semua datanya |
| `GET` | `/v1/workspaces/{id}/files?path=` | Daftar/isi file |
| `PUT` | `/v1/workspaces/{id}/files` | Tulis file (dengan versi/ETag untuk konflik) |
| `POST` | `/v1/workspaces/{id}/snapshot` | Buat snapshot (format sama dengan bundle Phase 5) |
| `GET` | `/v1/workspaces/{id}/snapshot/{snapshotId}` | Unduh snapshot |

### Eksekusi, terminal, build, emulator

| Method | Path | Fungsi |
|---|---|---|
| `POST` | `/v1/workspaces/{id}/exec` | Jalankan perintah allowlist/terbatas, streaming output |
| `WS` | `/v1/workspaces/{id}/terminal` | Terminal remote interaktif (PTY di sandbox) |
| `POST` | `/v1/workspaces/{id}/builds` | Mulai build (mis. Android debug/release) |
| `GET` | `/v1/workspaces/{id}/builds/{buildId}` | Status + log build |
| `GET` | `/v1/workspaces/{id}/builds/{buildId}/artifacts` | Daftar artifact + URL unduh bertanda tangan berumur pendek |
| `POST` | `/v1/workspaces/{id}/emulator` | Sesi emulator Android (bila layak secara biaya) |
| `DELETE` | `/v1/workspaces/{id}/emulator/{sessionId}` | Akhiri sesi emulator |

### Kuota & billing

| Method | Path | Fungsi |
|---|---|---|
| `GET` | `/v1/account/usage` | Pemakaian menit build, storage, bandwidth per periode |
| `GET` | `/v1/account/quota` | Batas plan saat ini + sisa kuota |
| `GET` | `/v1/account/invoices` | Riwayat tagihan (dari penyedia pembayaran) |

Format error seragam: `{ "error": { "code": "...", "message": "..." } }`
dengan kode HTTP yang jujur (401 belum login, 403 bukan anggota, 404 tidak
ada, 409 konflik versi, 429 kuota/rate limit, 507 storage penuh).

## Isolasi & batas resource (minimum sebelum rilis)

- Sandbox per sesi eksekusi: user non-root, filesystem workspace saja,
  tanpa akses metadata cloud (`169.254.169.254` dsb. diblokir), egress
  jaringan allowlist atau dimatikan secara default.
- Batas per plan, ditegakkan server: menit build/bulan, menit terminal,
  GB storage snapshot/artifact + retensi, konkurensi build, waktu maksimum
  per perintah/build, ukuran artifact maksimum.
- Build Android berjalan di image yang dipin versinya; artifact diunduh
  lewat URL bertanda tangan yang kedaluwarsa, bukan URL publik permanen.
- Log eksekusi tidak memuat secret; nilai yang mirip token/API key
  diredaksi sebelum disimpan/ditampilkan.

## Yang harus dites sebelum gate Phase 5 penuh lolos

- [ ] Build yang tidak sanggup lokal berjalan di cloud dan artifact-nya
  bisa diunduh + diinstal di HP.
- [ ] Uji isolasi: workspace A tidak bisa mengakses file/proses/jaringan
  workspace B; perintah berbahaya (fork bomb, exfiltrasi, metadata cloud)
  tertahan batas sandbox.
- [ ] Kuota ditegakkan: melewati batas menghasilkan 429 yang jelas, bukan
  tagihan kejutan; metering cocok dengan pemakaian nyata.
- [ ] Penghapusan akun/workspace benar-benar menghapus data + snapshot.
- [ ] Semua di atas di perangkat Android nyata: **BELUM DITES**.

Sampai daftar itu hijau, fitur yang boleh diklaim hanyalah klien Phase 5:
status GitHub Actions/artifact repo publik, snapshot lokal, konfigurasi
deployment, dan estimasi biaya dari angka pengguna sendiri.
