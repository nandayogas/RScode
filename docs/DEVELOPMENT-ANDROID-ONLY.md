# Pengembangan RScode Hanya dari Smartphone Android

Pemilik RScode tidak memiliki PC/laptop. Seluruh proses pengembangan harus realistis dilakukan dari HP Android dengan bantuan AI dan CI.

## Loop kerja utama

1. **Diskusi dan perencanaan dengan Muse dari HP.** Jelaskan tahap, bug, atau fitur. Minta analisis PRD, rencana file, kode lengkap, dan langkah tes.
2. **Edit source.** Pilihan:
   - Di RScode sendiri untuk file proyek yang sedang dikembangkan di dalam aplikasi.
   - Di GitHub web dari browser HP untuk mengubah repo RScode.
   - Di Termux untuk clone, edit teks, menjalankan tes frontend, dan Git.
3. **Commit/push dari HP** melalui GitHub web atau Termux Git.
4. **GitHub Actions menjalankan tes dan build debug APK.** Workflow repo: `.github/workflows/android-debug-apk.yml`.
5. **Unduh artifact APK dari GitHub Actions memakai browser HP**, ekstrak bila artifact berupa zip, lalu instal APK debug.
6. **Smoke test di HP** dan catat hasil: versi APK, langkah, hasil, screenshot/log error.
7. **Kirim error ke Muse** apa adanya: pesan error lengkap, langkah reproduksi, dan tahap yang sedang dikerjakan. AI membantu diagnosis, patch, dan tes regresi.
8. **Jangan lanjut tahap** sebelum gate tahap berjalan lolos atau blocker dicatat jujur.

## Instal debug APK dari HP

1. Buka repo di GitHub dari browser HP.
2. Masuk tab **Actions** → workflow **Android debug APK** → run terbaru yang hijau.
3. Di bagian **Artifacts**, unduh `rscode-debug-apk`.
4. Ekstrak zip artifact di Files/File Manager.
5. Ketuk file `.apk`, izinkan instal dari browser/file manager bila Android meminta.
6. Buka RScode dan lakukan smoke test Phase 1 di `docs/ROADMAP.md`.

Debug APK memakai debug signing otomatis. Itu bukan APK rilis Play Store dan tidak memakai keystore rilis pemilik.

## Termux (opsional, untuk frontend dan Git)

Install Termux dari sumber resmi proyeknya (F-Droid/GitHub), bukan build lama yang tidak terawat. Nama paket Termux bersifat rolling; verifikasi di HP dengan `pkg search nodejs` bila perintah gagal.

```bash
pkg update && pkg upgrade
pkg install git nodejs python
git --version
node --version
npm --version
python --version
```

Clone dan tes frontend:

```bash
git clone https://github.com/<owner>/<repo-rscode>.git
cd <repo-rscode>
npm ci
npm test
npm run build
npm run dev -- --host 127.0.0.1 --port 5173
```

Lalu buka `http://127.0.0.1:5173` di browser HP. Hentikan dev server dengan `Ctrl+C` di Termux.

Catatan jujur:

- Termux cocok untuk Git, frontend, dan tes TypeScript.
- Build APK Tauri/Rust/Android SDK penuh di HP tidak dijadikan jalur utama; itu berat dan rapuh. Jalur utama APK adalah GitHub Actions.
- Beberapa paket npm native dapat gagal di Android/Termux. Kirim error lengkap ke Muse; jangan mengarang workaround.

## Mengumpulkan log/error dari HP

Kirimkan:

- Tahap dan tujuan yang sedang dikerjakan.
- Langkah persis sampai error muncul.
- Pesan error lengkap (screenshot + teks bila bisa disalin).
- Untuk CI: nama workflow, run, job/step yang merah, dan log step tersebut.
- Untuk APK: versi Android, model HP, RAM, versi/nama file APK, dan apakah instal gagal atau aplikasi crash setelah dibuka.
- Untuk preview/autosave: file yang dibuka, perubahan terakhir, dan apakah proyek diekspor sebagai JSON sebelum mencoba pemulihan.

Jangan kirim API key, password, file keystore, atau isi `keystore.properties` ke chat/issue/log.

## Troubleshooting

| Masalah | Penyebab umum | Solusi |
|---|---|---|
| Instal APK diblokir | Izin instal dari browser/file manager belum aktif, APK korup, arsitektur tidak cocok | Izinkan instal untuk aplikasi sumbernya, unduh ulang artifact, pastikan APK arm64 untuk HP arm64 |
| Android bilang aplikasi tidak terinstal | Konflik signature debug dari build lain, versi lebih rendah, ruang penuh | Hapus versi debug lama bila datanya tidak penting, bebaskan ruang, instal APK terbaru |
| CI gagal di `npm ci` | Lockfile tidak sinkron, registry/network | Baca log step, perbaiki `package.json`/`package-lock.json` bersama, rerun workflow |
| CI gagal Rust/Android | Target/NDK/SDK atau error compile | Salin error pertama yang relevan, bukan hanya baris terakhir; perbaiki kode/config lalu rerun |
| Preview kosong | Tidak ada HTML, JS error, CSS/JS belum tersimpan | Pastikan ada `index.html`, muat ulang preview, periksa sintaks JS/CSS, ekspor JSON sebagai backup |
| Autosave tidak kembali | `localStorage` dibersihkan, browser/webview berbeda, storage penuh | Ekspor proyek JSON berkala; jangan hapus data aplikasi sebelum ekspor |
| AI error HTTP 401/403 | API key salah/tidak berizin | Periksa key dan izin provider; jangan kirim key ke chat |
| AI error HTTP 404 | Base URL/model salah | Base URL OpenAI-compatible biasanya berakhir `/v1`; model harus persis dari provider |
| AI timeout | Provider lambat/network | Coba lagi, kecilkan konteks file aktif, periksa koneksi |
| Termux `Unable to locate package` | Indeks paket lama/nama berubah | `pkg update`, lalu `pkg search nodejs`; gunakan nama hasil pencarian |
| Dev server tidak terbuka | Port bentrok/server berhenti | Hentikan proses lama, jalankan lagi, buka `127.0.0.1:5173` |

## Aturan keamanan selama pengembangan dari HP

- Keystore rilis disimpan pemilik sendiri, terenkripsi, tidak disebar, tidak masuk repo/zip/artifact.
- API key hanya dimasukkan ke panel AI RScode (`sessionStorage`) atau secret CI; tidak ditulis di kode.
- Token GitHub tidak ditempel ke chat publik/issue. Gunakan login GitHub/SSH key/credential helper yang aman.
- Setiap tahap harus punya kode lengkap, daftar file, instruksi dependency, cara run/test dari Android, troubleshooting, dan status tes jujur.
