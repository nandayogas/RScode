# Phase 2 — Core IDE (increment lokal)

Status: increment Phase 2 selesai di level source frontend dan terverifikasi unit test + build
(2026-12-30). Uji di perangkat Android nyata: **BELUM DITES**. Ini bukan seluruh Phase 2 PRD:
storage Android asli, terminal shell asli, Git remote, dan autocomplete mendalam masih fase
berikutnya (lihat `docs/ROADMAP.md`).

## Yang diimplementasikan

| Fitur | Modul | UI |
|---|---|---|
| Search/replace lintas file (case, kata utuh, regex + error regex invalid, ganti satu/semua) | `src/lib/search.ts` | Panel "Cari & Ganti" (tab Lainnya / command palette) |
| Command palette (registry + fuzzy ranking) | `src/lib/commands.ts` | Tombol "Perintah" / `Ctrl+K` / `Cmd+K`, Enter = perintah pertama, Esc = tutup |
| Settings (tema gelap/terang, font editor 10–24px, tab size, word wrap, validasi + fallback) | `src/lib/settings.ts` | Panel "Pengaturan", persisten `localStorage` |
| Template proyek (Web Kosong, Aplikasi Todo, Catatan Markdown) | `src/lib/templates.ts` | Panel "Template": tambah ke folder baru (tanpa menimpa) atau proyek baru (konfirmasi) |
| Git lokal (init, status, diff, stage, commit, branch, riwayat) | `src/lib/git.ts` | Panel "Git Lokal", persisten `localStorage` (`rscode.git.v1`) |
| Abstraksi storage proyek (adapter async) | `src/lib/storage.ts` | Autosave/recovery lewat `LocalStorageProjectStorage` |

Setiap modul punya unit test sukses/gagal/edge di `src/lib/*.test.ts`.

## Batas jujur

- **Git lokal bukan Git asli.** Implementasi orisinal berbasis snapshot penuh per commit,
  kompatibel dengan Git *dalam konsep* saja. Tidak ada format objek `.git`, remote,
  clone/pull/push, merge, atau kredensial. Pindah branch menolak perubahan belum commit yang
  akan tertimpa (peringatan konflik); perubahan yang tidak bertabrakan dibawa serta.
  Snapshot penuh cocok untuk proyek kecil di HP, boros untuk repo besar.
- **Diff** line-based (LCS) gaya unified; file sangat besar (>±632 baris dua sisi) memakai
  fallback tampil-semua.
- **Settings**: mengubah tema/font/tab/wrap membangun ulang state editor; isi dan posisi
  kursor dipertahankan, riwayat undo editor tereset.
- **Search** menampilkan maksimal 200 kecocokan di UI (modul mengembalikan semuanya).
  Regex zero-length (mis. `a*`) tidak dilaporkan sebagai kecocokan.
- **Template** "Tambahkan" gagal total bila ada satu pun path tujuan sudah ada — tidak ada
  penimpaan diam-diam dan tidak ada penambahan setengah jalan yang dilaporkan sukses.
- Impor JSON / proyek baru dari template mereset state Git lokal (disebutkan di status bar).

## Kontrak adapter storage Android (belum terhubung — BELUM DITES)

`ProjectStorageAdapter` (`src/lib/storage.ts`) adalah antarmuka async yang harus diimplementasikan
adapter Android nanti, tanpa mengubah pemanggil di `App.tsx`:

```ts
interface ProjectStorageAdapter {
  readonly id: string;
  load(): Promise<PersistedProject | null>;   // null = belum ada proyek tersimpan
  save(data: PersistedProject): Promise<void>; // reject = gagal; UI menampilkan status gagal
  clear(): Promise<void>;
}
```

Rencana adapter Android (Tauri 2, command Rust di `src-tauri`):

1. **App-private storage** (default, tanpa permission): simpan `PersistedProject` sebagai JSON
   di direktori data aplikasi (`filesDir`), tulis atomik (tulis file sementara lalu rename),
   simpan salinan recovery terpisah seperti adapter localStorage sekarang.
2. **Storage Access Framework** (opsional, atas pilihan pengguna): pengguna memilih folder
   lewat `ACTION_OPEN_DOCUMENT_TREE`; URI tree + permission persisten disimpan, file proyek
   ditulis sebagai file asli di folder itu. Harus menangani permission dicabut, folder
   dihapus/dipindah, dan konflik perubahan eksternal — semuanya **BELUM DITES**.
3. Validasi tetap wajib: data dari storage mana pun melewati `parsePersistedProject` /
   `isValidProjectState` sebelum dipakai; path traversal ditolak.
4. Migrasi: adapter baru membaca data localStorage lama sekali, lalu menandainya termigrasi;
   data lama tidak dihapus sebelum salinan baru terverifikasi terbaca.

Sampai adapter itu ada dan diuji di perangkat, penyimpanan nyata tetap `localStorage`
WebView. Jangan mengklaim akses storage Android asli.

## Cara tes manual (setelah APK tersedia)

1. Buka aplikasi, tekan `Ctrl+K` / tombol Perintah, ketik "git", Enter.
2. Panel Git Lokal → Inisialisasi → Stage Semua → isi pesan → Commit. Ubah file, cek status
   `modified`, Lihat Diff, buat branch, pindah branch.
3. Panel Cari & Ganti: cari kata yang ada di beberapa file, coba regex invalid `(`, ganti satu,
   ganti semua.
4. Panel Template: tambahkan Todo ke folder `contoh`, buka `contoh/index.html`, Preview.
5. Panel Pengaturan: tema terang, font 18px; tutup dan buka lagi aplikasi — pengaturan dan
   proyek harus pulih dari autosave.

Semua langkah di atas di perangkat nyata: **BELUM DITES**.
