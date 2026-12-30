# RScode — Kesiapan Rilis Google Play

Dokumen ini adalah checklist + strategi rilis. **Belum ada rilis Play Store.**
Tidak ada keystore/password di repo; pemilik membuat, menyimpan, dan
membackup keystore sendiri (lihat `docs/KEYSTORE.md`). Semua yang belum
dijalankan di perangkat/CI/Play Console ditandai **BELUM DITES**.

Audit dasar (2026-12-30, lokal): `src-tauri/tauri.conf.json` —
`productName: RScode`, `identifier: id.rscode.app`, `version: 0.1.0`,
`bundle.android.minSdkVersion: 24`, `bundle.android.versionCode: 1`,
ikon `src-tauri/icons/icon.png` (512×512). Proyek Android hasil generate
(`src-tauri/gen/android/app/build.gradle.kts`, gitignored):
`compileSdk = 37`, `targetSdk = 37`, `minSdk = 24`, AGP 9.5.2,
Gradle 9.9.2, satu-satunya permission `INTERNET`,
`usesCleartextTraffic=false` untuk release.

## 1. Syarat resmi Google Play (dicek 2026-12-30)

| Syarat | Ketentuan | Sumber resmi |
|---|---|---|
| Target API level | Mulai **31 Agustus 2026**, aplikasi baru **dan** update aplikasi (ponsel/tablet) wajib menargetkan **Android 16 (API level 36) atau lebih tinggi**. Perpanjangan sampai 1 Nov 2026 sudah lewat. | https://support.google.com/googleplay/android-developer/answer/11926878?hl=en-GB |
| Format upload | Aplikasi baru wajib **Android App Bundle (AAB)**, bukan APK. **Play App Signing wajib** untuk semua aplikasi baru sejak Agustus 2021: kamu menandatangani AAB dengan *upload key* milikmu, Google memegang *app signing key* final. | https://developer.android.com/studio/publish/upload-bundle dan https://developer.android.com/guide/app-bundle/faq |
| Data safety | Semua developer wajib mengisi form Data safety di Play Console (termasuk aplikasi yang tidak mengumpulkan data) + tautan privacy policy. | https://support.google.com/googleplay/android-developer/answer/10787469?hl=en-GB |
| Privacy policy | Wajib ditautkan di store listing **dan di dalam aplikasi**, meski aplikasi tidak mengakses data pribadi/sensitif. Harus URL publik aktif (https, SSL valid), bisa diakses worldwide tanpa login/geofencing, halaman web standar (bukan PDF/unduhan), spesifik untuk aplikasi ini. | https://support.google.com/googleplay/android-developer/answer/9859455 |
| Aset listing | Ikon 512×512 PNG 32-bit (maks 1024 KB), feature graphic 1024×500 JPEG/PNG 24-bit, deskripsi singkat maks 80 karakter, screenshot per tipe perangkat (s.d. 8). | https://support.google.com/googleplay/android-developer/answer/9866151?hl=en-my |

Periksa ulang halaman-halaman di atas saat benar-benar akan submit —
syarat target API naik tiap tahun.

### Posisi RScode terhadap syarat

- `targetSdk 37` (compile 37) **di atas** minimum API 36 → memenuhi syarat
  target API saat ini, *asalkan build rilis benar-benar memakai jalur 37*.
- ⚠️ **Jalur fallback 36 tidak boleh dipakai untuk rilis.**
  `scripts/patch-android-sdk.mjs` menurunkan compile/target SDK ke 36 bila
  platform 37 tidak tersedia (fallback agar build debug tetap jalan).
  API 36 memang masih memenuhi minimum hari ini, tetapi: (a) itu bukan
  konfigurasi yang direncanakan/dites untuk rilis, (b) minimum akan naik
  lagi (pola tahunan: API 37 berikutnya), dan build 36 akan langsung
  tertolak saat itu. Job rilis di workflow menyetel
  `RSCODE_ANDROID_SDK: "37"` (memaksa 37, melewati fallback) dan langkah
  verifikasi gagal bila `targetSdk` hasil akhir bukan 37.
- Format saat ini baru debug APK. AAB rilis: **BELUM DITES** (job CI
  disiapkan, belum pernah dijalankan).
- `minSdk 24` tidak masalah untuk Play; itu hanya menentukan perangkat
  tertua yang bisa memasang.

## 2. Strategi versi: versionName (semver) → versionCode

- `versionName` = semver `MAJOR.MINOR.PATCH`, sumber tunggal:
  `version` di `src-tauri/tauri.conf.json` (samakan `package.json`).
  Tauri meneruskannya ke `tauri.android.versionName`.
- `versionCode` = integer yang **wajib naik pada setiap upload** ke Play
  (termasuk internal/closed testing dan draft yang tidak jadi dirilis;
  nomor yang sudah pernah diupload tidak bisa dipakai ulang). Diatur di
  `bundle.android.versionCode` pada `tauri.conf.json`
  (`autoIncrementVersionCode` saat ini `false` — naikkan manual, sadar).
- Rumus yang dipakai RScode:

  ```text
  versionCode = MAJOR*100000 + MINOR*1000 + PATCH*10 + BUILD
  BUILD = 0..9, nomor build ulang untuk semver yang sama
  Syarat: MINOR < 100, PATCH < 100
  Contoh: 0.1.0 build 0 → 1000 · 0.1.0 build 1 → 1001 · 1.0.0 → 100000
  ```

- Aturan naik:
  1. Upload pertama ke Play memakai rumus di atas (0.1.0 → `1000`),
     menggantikan `versionCode: 1` yang sekarang (belum pernah diupload,
     jadi aman diganti). Perubahan ini dilakukan saat menyiapkan rilis,
     bukan sekarang.
  2. Build ulang semver sama (mis. perbaikan sebelum rilis publik):
     naikkan BUILD. BUILD mentok 9 → naikkan PATCH.
  3. Fitur baru → MINOR naik, PATCH/BUILD reset 0. Perubahan breaking /
     rilis besar → MAJOR naik.
  4. Jangan pernah menurunkan atau memakai ulang versionCode; Play
     menolak upload yang versionCode-nya tidak lebih besar dari yang
     sudah ada. Batas maksimum Play: 2.100.000.000 (rumus di atas jauh
     di bawahnya).
  5. Catat pasangan versionName/versionCode + tanggal + track di catatan
     rilis setiap upload, supaya tidak ada nomor yang terpakai dua kali.

## 3. Jalur build AAB rilis (CI)

Job `release-aab` sudah ditambahkan ke salinan workflow
`docs/android-debug-apk.workflow.yml` (lihat §7 soal menyalinnya ke
GitHub). Sifat job itu:

- Hanya jalan lewat **workflow_dispatch** (Run workflow manual), tidak
  ikut jalan pada push ke `main`.
- JDK 21, platform/build-tools Android 37, `RSCODE_ANDROID_SDK=37`.
- Menjalankan test frontend + Rust core, `tauri android init`, lalu
  `npm run tauri android build -- --aab --target aarch64`.
- Memverifikasi `targetSdk = 37` pada proyek hasil generate; gagal bila
  bukan 37 (menangkap fallback 36).
- Mengunggah artifact `rscode-release-aab-unsigned` berisi `.aab` +
  `SHA256SUMS.txt`.
- **AAB hasil job ini unsigned** (tidak ada signing config rilis, tidak
  ada secret yang dibaca). AAB unsigned **tidak bisa** diupload ke Play;
  gunanya membuktikan jalur build AAB + SDK 37 hijau. Status: **BELUM
  DITES** sampai job benar-benar dijalankan di GitHub Actions.
- ABI: saat ini hanya `aarch64` (arm64), mengikuti jalur debug yang ada.
  Konsekuensi: Play hanya menawarkan aplikasi ke perangkat arm64
  (mayoritas perangkat modern). Menambah `armv7`/`x86_64` adalah
  keputusan cakupan perangkat terpisah — lakukan hanya setelah build
  multi-ABI dites. **BELUM DITES.**

### Menandatangani dengan upload key milik pemilik

Dua jalur, pilih satu. Keduanya memakai keystore yang dibuat + disimpan
pemilik sendiri (`docs/KEYSTORE.md`); jangan pernah commit file
`.jks`/`.keystore` atau password-nya.

**Jalur A — GitHub Secrets (CI menandatangani).** Simpan di
*Settings → Secrets and variables → Actions* repo, hanya nama-namanya
yang didokumentasikan di sini, nilainya tidak pernah ditulis di repo:

| Nama secret | Isi (diisi pemilik langsung di GitHub) |
|---|---|
| `RSCODE_UPLOAD_KEYSTORE_BASE64` | File keystore upload, di-encode base64 |
| `RSCODE_UPLOAD_STORE_PASSWORD` | Password keystore |
| `RSCODE_UPLOAD_KEY_ALIAS` | Alias kunci upload |
| `RSCODE_UPLOAD_KEY_PASSWORD` | Password kunci |

Job penandatangan (belum dibuat — buat hanya saat pemilik siap mengisi
secret) men-decode keystore ke file sementara di runner, menulis
`keystore.properties` sementara yang menunjuk ke file itu, build AAB,
lalu menghapus keduanya; artifact yang diupload hanya AAB bertanda
tangan, **bukan** keystore hasil decode. Batasi job itu ke
workflow_dispatch + environment GitHub dengan required reviewer bila
tersedia.

**Jalur B — lokal/Termux.** Pemilik menandatangani AAB unsigned sendiri
di perangkat yang ia kendalikan (mis. `jarsigner`/`apksigner` dari
Android SDK, atau Gradle dengan `keystore.properties` lokal). Keystore
tidak pernah meninggalkan perangkat pemilik.

Di Play Console, aktifkan **Play App Signing** saat membuat aplikasi dan
daftarkan sertifikat upload key tersebut; setelah itu setiap AAB harus
ditandatangani upload key yang sama (kehilangan upload key bisa di-reset
lewat Play Console; app signing key dipegang Google).

## 4. Signing config Gradle (template)

`src-tauri/gen/` adalah hasil generate `tauri android init` dan
gitignored — **edit manual di sana hilang setiap kali proyek
di-generate ulang** (termasuk di CI). Karena itu signing harus diterapkan
salah satu dari:

1. **Via CI secret/env** (Jalur A di atas): langkah CI menulis
   `keystore.properties` + menyisipkan signing config ke
   `app/build.gradle.kts` hasil generate sebelum build; atau
2. **Keputusan commit `gen/`**: pemilik memutuskan meng-commit proyek
   Android hasil generate (menghapus `src-tauri/gen/` dari `.gitignore`)
   supaya signing config ikut ter-version. Konsekuensi: repo memuat
   proyek hasil generate yang harus dirawat manual saat Tauri naik versi.
   Keputusan ini milik pemilik, belum diambil.

Template pola signing (sudah ada juga di `docs/KEYSTORE.md`), membaca
`keystore.properties` lokal yang gitignored — salin
`keystore.properties.example` ke `src-tauri/gen/android/keystore.properties`
dan isi **secara lokal saja**:

```kotlin
import java.io.FileInputStream
import java.util.Properties

val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties()
if (keystorePropertiesFile.exists()) {
    keystoreProperties.load(FileInputStream(keystorePropertiesFile))
}

android {
    signingConfigs {
        create("release") {
            if (keystorePropertiesFile.exists()) {
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
            }
        }
    }
    buildTypes {
        getByName("release") {
            if (keystorePropertiesFile.exists()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}
```

Periksa `app/build.gradle.kts` hasil generate versi Tauri yang dipakai
sebelum menyisipkan (struktur bisa berubah antar versi; file saat ini
sudah mengimpor `java.util.Properties` untuk `tauriProperties`).
Tanpa `keystore.properties`, build release menghasilkan AAB unsigned —
itulah perilaku job CI saat ini. Penerapan template ini: **BELUM DITES.**

## 5. Checklist ikon / nama / metadata

- [ ] Nama aplikasi: `RScode` (`productName` + label manifest dari
  generate). Judul listing Play maks 30 karakter — "RScode" aman.
  Periksa tidak ada merek lain yang bentrok sebelum submit.
- [ ] Package name `id.rscode.app` bersifat permanen setelah upload
  pertama — pastikan ini nama final sebelum membuat aplikasi di Play
  Console.
- [ ] Ikon: `src-tauri/icons/icon.png` 512×512 saat ini placeholder
  hasil generate CI (gradien + garis diagonal). Untuk rilis: ikon final
  512×512 PNG 32-bit maks 1024 KB untuk listing, dan pastikan ikon
  launcher/adaptive di dalam AAB berasal dari sumber yang sama
  (Tauri men-generate mipmap dari `icons/icon.png` saat `android init`).
  Tanpa badge/teks klaim peringkat/harga.
- [ ] Kategori: Tools (atau Productivity). Tag yang relevan saja.
- [ ] Email kontak developer + situs web (domain pemilik) diisi di
  Play Console; email harus aktif dipantau (dipakai Google untuk
  pemberitahuan kebijakan).
- [ ] Deklarasi iklan: **tidak ada iklan** (tidak ada SDK iklan di
  dependency saat ini — verifikasi ulang saat submit).
- [ ] Akses aplikasi untuk reviewer: tidak ada login/akun, jadi tidak
  perlu kredensial demo. Catat untuk reviewer bahwa panel AI butuh API
  key provider milik pengguna sendiri dan aplikasi berfungsi penuh
  tanpa itu (editor/preview/terminal virtual).
- [ ] Target audience: bukan aplikasi anak; jangan masuk program
  Families. Tentukan kelompok usia target (mis. 13+ atau 18+ —
  pertimbangkan syarat usia provider AI yang mungkin dipakai pengguna)
  dan jawab konsisten di kuesioner konten.

## 6. Checklist store listing

- [ ] **Screenshot ponsel:** 2–8 buah dari perangkat/emulator nyata,
  menampilkan editor, explorer file, preview, panel AI, terminal
  virtual, pengaturan. Harus mencerminkan UI versi yang dirilis.
  **BELUM DITES** — belum ada screenshot dari build Android nyata.
- [ ] **Screenshot tablet 7" & 10":** opsional tapi dianjurkan bila
  mengklaim dukungan layar besar (layout tiga kolom ada di layar lebar;
  uji dulu di tablet/emulator sebelum mengklaim). Untuk large screen,
  Play menganjurkan min. 4 screenshot 1080–7680 px, rasio 16:9/9:16.
- [ ] **Feature graphic:** 1024×500, JPEG/PNG 24-bit tanpa alpha,
  elemen penting di tengah (zona potong di tepi), tanpa kata klaim
  ("terbaik", "#1", "gratis", dsb.).
- [ ] **Deskripsi singkat** (maks 80 karakter) — draft:
  - ID: `Editor kode mobile-first dengan preview dan asisten AI pilihanmu.` (65)
  - EN: `Mobile-first code editor with preview and your own AI assistant.` (64)
- [ ] **Deskripsi lengkap** (maks 4000 karakter) — draft di bawah;
  sesuaikan dengan fitur versi yang benar-benar dirilis, jangan
  mengklaim fitur roadmap (Git remote, LSP, cloud, marketplace) yang
  belum ada.
- [ ] **Catatan rilis** per versi, bahasa listing ID + EN.
- [ ] Alt text untuk ikon/feature graphic/screenshot (maks 140 karakter).

### Draft deskripsi lengkap (Bahasa Indonesia)

```text
RScode adalah lingkungan pengembangan mobile-first untuk Android:
ponselmu adalah mesin pengembanganmu.

Tulis dan kelola proyek langsung dari ponsel dengan editor kode
multi-tab (penyorotan sintaks JavaScript/TypeScript, HTML, CSS, JSON,
Markdown, Python, dan Rust), penjelajah file, pencarian dan penggantian
lintas file, palet perintah, template proyek, serta autosave dan
pemulihan otomatis. Pratinjau HTML/CSS/JS berjalan di sandbox terpisah,
dan terminal virtual membantu mengelola file proyek.

Panel AI bersifat opsional dan memakai provider kompatibel-OpenAI
pilihanmu sendiri: kamu memasukkan base URL, model, dan API key milikmu.
API key hanya disimpan selama sesi aplikasi dan tidak dikirim ke
pengembang RScode. Tanpa provider AI pun editor, preview, dan terminal
tetap berfungsi penuh.

Proyek, pengaturan, dan riwayat Git lokal tersimpan di perangkat ini.
RScode tidak memiliki akun pengguna, iklan, atau pelacakan analitik.

Catatan: terminal RScode adalah terminal virtual di atas file proyek,
bukan shell Android. Git yang tersedia adalah Git lokal berbasis
snapshot (tanpa clone/push/pull). Fitur lanjutan seperti LSP dan cloud
workspace masih dalam roadmap.
```

### Draft full description (English)

```text
RScode is a mobile-first development environment for Android: your
phone is your development machine.

Write and manage projects right from your phone with a multi-tab code
editor (syntax highlighting for JavaScript/TypeScript, HTML, CSS, JSON,
Markdown, Python, and Rust), a file explorer, project-wide
search-and-replace, a command palette, project templates, and autosave
with recovery. HTML/CSS/JS preview runs in an isolated sandbox, and a
virtual terminal helps manage project files.

The AI panel is optional and uses your own OpenAI-compatible provider:
you enter your own base URL, model, and API key. The API key is kept
only for the app session and is never sent to the RScode developer.
The editor, preview, and terminal work fully without any AI provider.

Your projects, settings, and local Git history stay on this device.
RScode has no user accounts, no ads, and no analytics tracking.

Note: the RScode terminal is a virtual terminal over project files,
not an Android shell. The included Git is a local snapshot-based Git
(no clone/push/pull). Advanced features such as LSP and cloud
workspaces are on the roadmap.
```

## 7. Data safety — jawaban berdasarkan perilaku aplikasi saat ini

Verifikasi dari kode (2026-12-30): dependency frontend hanya React,
CodeMirror, dan Tauri API — tidak ada SDK analitik/iklan/crash-reporting.
Tidak ada akun/login. Permission Android hanya `INTERNET`.

Yang tersimpan **lokal di perangkat** (`localStorage` WebView):
proyek/file pengguna (`rscode.project.v1`), snapshot recovery
(`rscode.recovery.v1`), pengaturan (`rscode.settings.v1`), state Git
lokal (`rscode.git.v1`). Data lokal yang tidak meninggalkan perangkat
bukan "collection" menurut definisi Data safety.

Yang disimpan **hanya selama sesi** (`sessionStorage`): base URL, model,
tipe tugas, dan **API key provider AI milik pengguna**
(`src/components/AiPanel.tsx`). API key dikirim hanya sebagai header
`Authorization` ke provider yang dikonfigurasi pengguna, saat pengguna
menekan kirim.

Satu-satunya trafik jaringan aplikasi: `POST {baseUrl}/chat/completions`
ke provider AI pilihan pengguna, berisi prompt pengguna, riwayat chat
sesi itu, nama proyek + daftar path file, dan — bila checkbox "sertakan
file aktif" aktif (default aktif) — isi file aktif (maks 12.000
karakter). Tidak ada server pengembang RScode. Selain itu, kode
HTML/JS yang ditulis pengguna sendiri dan dijalankan di preview sandbox
dapat menghubungi server yang ditentukan kode pengguna itu sendiri.

Rekomendasi pengisian form (konservatif; putuskan final saat mengisi
form di Play Console dan samakan persis dengan privacy policy):

- [ ] "Does your app collect or share any of the required user data
  types?" → **Yes** (karena isi file/prompt diteruskan ke provider AI
  pihak ketiga atas tindakan pengguna), kecuali pemilik memutuskan
  sebaliknya setelah membaca definisi "collection/sharing" dan
  pengecualian transfer yang diinisiasi pengguna pada form saat itu.
  Jangan menjawab "No" hanya karena pengembang tidak menerima data —
  itu titik yang paling sering jadi temuan review.
- [ ] Tipe data: **Files and docs** (isi file aktif) dan **Messages →
  Other in-app messages** (prompt/chat AI). Collected: ya. Shared: ya
  (ke provider AI pilihan pengguna). Purpose: App functionality.
  Optional: ya (pengguna bisa memakai aplikasi tanpa AI dan bisa
  mematikan penyertaan file aktif).
- [ ] API key: bukan data yang dikumpulkan pengembang; jangan
  mendeklarasikannya sebagai dikumpulkan, tetapi jelaskan di privacy
  policy bahwa key dikirim ke provider pilihan pengguna.
- [ ] "Is all user data encrypted in transit?" → Ya untuk build rilis
  (`usesCleartextTraffic=false`; provider harus HTTPS). Pastikan tidak
  ada jalur HTTP yang lolos sebelum menjawab Ya. **BELUM DITES** di
  perangkat.
- [ ] "Do you provide a way for users to request data deletion?" →
  Tidak ada akun/data di server pengembang; data lokal dihapus dengan
  menghapus proyek di aplikasi atau uninstall/clear data. Data yang
  sudah terkirim ke provider AI tunduk pada kebijakan provider itu.
  Jawab sesuai pilihan yang tersedia di form dan jelaskan di privacy
  policy.
- [ ] Tidak ada: lokasi, kontak, kalender, foto/video, audio, data
  keuangan/kesehatan, device ID untuk pelacakan, data untuk iklan/
  analitik/pemasaran.

Setiap perubahan fitur (akun, cloud sync, analitik, crash reporting,
Git remote) mewajibkan form ini + privacy policy diperbarui **sebelum**
versi itu dirilis.

## 8. Kuesioner rating konten (IARC) — panduan jawaban

Jawab berdasarkan aplikasi itu sendiri, bukan isi file yang mungkin
dibuat pengguna:

- Kategori: Utility/Productivity (bukan game).
- Kekerasan, seksualitas, bahasa kasar, narkoba/alkohol, judi: **tidak
  ada** dalam aplikasi.
- Pengguna bisa berinteraksi/berbagi konten dengan pengguna lain di
  dalam aplikasi: **tidak** (tidak ada akun, feed, chat antar-pengguna,
  atau publikasi konten).
- Konten buatan pengguna yang dibagikan publik: **tidak**.
- Akses internet tanpa batas / browser: aplikasi bukan browser; akses
  jaringan hanya ke provider AI yang dikonfigurasi pengguna dan kode
  preview milik pengguna sendiri. Jawab sesuai redaksi pertanyaan saat
  mengisi; bila ditanya soal konten hasil AI generatif, jawab **ya**
  (panel AI menampilkan jawaban model provider pilihan pengguna) dan
  jelaskan pengguna memakai provider + key sendiri.
- Pembelian dalam aplikasi: **tidak ada** saat ini.
- Hasil rating diharapkan Everyone/3+–7+ setara, tetapi hasil akhir
  ditentukan IARC. **BELUM DITES.**

## 9. Privacy policy — syarat penempatan

- Draft siap salin: `docs/PRIVACY-POLICY-DRAFT.md` (ID + EN, placeholder
  nama developer/email/domain). Draft itu **belum** ditinjau hukum.
- Terbitkan di domain pemilik sebagai halaman web biasa, contoh
  `https://<domain>/rscode/privacy` — HTTPS aktif, tanpa login,
  bisa diakses worldwide, bukan PDF.
- Tautkan URL yang sama di: Play Console (App content → Privacy policy)
  **dan di dalam aplikasi** (mis. layar Pengaturan/Tentang — tautan
  dalam aplikasi ini **belum ada di UI saat ini**, tambahkan sebelum
  rilis; di luar cakupan audit dokumen ini).
- Isi privacy policy, form Data safety, dan perilaku aplikasi harus
  konsisten satu sama lain; perbarui ketiganya bersamaan bila perilaku
  data berubah.

## 10. Urutan menuju rilis (ringkas)

1. [ ] Debug APK hijau di CI + smoke test perangkat nyata (gate Phase 1).
2. [ ] Job `release-aab` hijau; AAB unsigned terverifikasi targetSdk 37.
3. [ ] Ikon final, screenshot nyata, feature graphic.
4. [ ] Privacy policy terbit di domain pemilik + tautan di dalam aplikasi.
5. [ ] Akun Play Console developer terverifikasi; buat aplikasi
   `id.rscode.app`; aktifkan Play App Signing; daftarkan upload key.
6. [ ] Naikkan `versionCode` sesuai rumus (§2); build AAB bertanda
   tangan upload key (Jalur A atau B, §3).
7. [ ] Upload ke internal testing dulu; uji instalasi dari Play di
   perangkat nyata. (Akun personal baru mungkin wajib closed testing
   dengan jumlah tester + durasi tertentu sebelum production — periksa
   syarat yang berlaku di Play Console saat itu.)
8. [ ] Isi listing, Data safety, rating konten, target audience,
   deklarasi iklan; submit review; rilis bertahap.

## 11. Menyalin workflow ke GitHub

Integrasi Muse tidak punya izin `workflows` (push file
`.github/workflows/*` ditolak 403), jadi pemilik/parent harus menyalin
ulang **seluruh isi** `docs/android-debug-apk.workflow.yml` ke
`.github/workflows/android-debug-apk.yml` di GitHub (tab Actions →
edit file workflow) setelah perubahan job `release-aab` ini, lalu
commit. Lihat `docs/CI-WORKFLOW-SETUP.md`. Job baru hanya berjalan saat
workflow dijalankan manual (workflow_dispatch) dan tidak membaca secret
apa pun.

## BELUM DITES (ringkasan)

- Job CI `release-aab` dan AAB yang dihasilkannya (belum pernah jalan).
- Signing config template + kedua jalur penandatanganan.
- Build multi-ABI selain arm64; perilaku targetSdk 37 di perangkat nyata.
- Screenshot/tablet, ikon final, feature graphic.
- Pengisian Data safety, rating konten, dan review Play Console.
- Tautan privacy policy di dalam aplikasi (belum ada di UI).
