# DRAFT Kebijakan Privasi RScode / RScode Privacy Policy (DRAFT)

> **STATUS: DRAFT — BELUM DITERBITKAN.**
> Dokumen ini adalah draf isi halaman privacy policy untuk diterbitkan
> pemilik di domainnya sendiri (contoh: `https://<DOMAIN>/rscode/privacy`).
> Ganti semua placeholder `<...>` sebelum terbit, baca ulang, dan lakukan
> peninjauan hukum sendiri — draf ini bukan nasihat hukum. Isi draf
> disesuaikan dengan perilaku aplikasi RScode saat ini (diverifikasi dari
> kode, 2026-12-30) dan harus diperbarui bila perilaku data aplikasi
> berubah (akun, cloud sync, analitik, dsb.), bersamaan dengan form
> Data safety di Google Play Console.

Placeholder yang wajib diganti:

- `<NAMA_DEVELOPER>` — nama developer/pemilik aplikasi
- `<EMAIL_KONTAK>` — email kontak yang aktif dipantau
- `<DOMAIN>` — domain tempat halaman ini diterbitkan
- `<TANGGAL_BERLAKU>` — tanggal kebijakan mulai berlaku

---

## Bahasa Indonesia

# Kebijakan Privasi RScode

Terakhir diperbarui: `<TANGGAL_BERLAKU>`

RScode adalah aplikasi editor kode mobile-first untuk Android yang
dikembangkan oleh `<NAMA_DEVELOPER>` ("kami"). Kebijakan ini menjelaskan
data apa yang ditangani RScode dan bagaimana data itu diperlakukan.

### Ringkasan

- RScode **tidak memiliki akun pengguna** dan **tidak mengoperasikan
  server** untuk data Anda.
- Proyek, file, pengaturan, dan riwayat Git lokal Anda tersimpan
  **hanya di perangkat Anda**.
- RScode **tidak memakai analitik, iklan, atau pelacakan** pihak ketiga.
- Satu-satunya pengiriman data ke jaringan yang dilakukan RScode adalah
  ke **provider AI yang Anda konfigurasi sendiri**, hanya saat Anda
  memakai panel AI dan menekan tombol kirim.

### Data yang tersimpan di perangkat Anda

RScode menyimpan data berikut secara lokal di penyimpanan aplikasi di
perangkat Anda:

- File dan struktur proyek yang Anda buat atau impor;
- Snapshot pemulihan (recovery) untuk autosave;
- Pengaturan editor (tema, font, ukuran tab, word wrap);
- State Git lokal berbasis snapshot (riwayat commit lokal).

Data ini tidak dikirim ke kami dan tidak dapat kami akses. Menghapus
proyek di dalam aplikasi, membersihkan data aplikasi, atau meng-uninstall
RScode akan menghapus data lokal tersebut dari perangkat Anda. Fitur
ekspor proyek menghasilkan file JSON yang Anda simpan/bagikan sendiri;
file itu berada di luar kendali kami setelah Anda ekspor.

### Panel AI dan API key Anda

Panel AI RScode bersifat opsional. Untuk memakainya, Anda memasukkan
sendiri alamat provider AI yang kompatibel dengan OpenAI (base URL),
nama model, dan API key milik Anda.

- API key, base URL, dan model hanya disimpan di penyimpanan sesi
  aplikasi (`sessionStorage`) selama sesi berjalan, bukan di penyimpanan
  permanen, dan tidak pernah dikirim ke kami.
- Saat Anda mengirim pesan di panel AI, RScode mengirimkan langsung dari
  perangkat Anda ke provider yang Anda konfigurasi: pesan Anda, riwayat
  percakapan pada sesi tersebut, nama proyek dan daftar path file, dan —
  bila opsi "sertakan file aktif" Anda aktifkan — isi file yang sedang
  aktif (dibatasi 12.000 karakter). API key Anda dikirim ke provider
  tersebut sebagai kredensial otorisasi, sebagaimana diperlukan provider.
- Pengiriman ini hanya terjadi atas tindakan Anda menekan tombol kirim.
  RScode tidak mengirim apa pun ke provider AI di latar belakang.
- Data yang diterima provider AI tunduk pada kebijakan privasi dan
  syarat layanan provider yang Anda pilih. Kami tidak mengendalikan dan
  tidak bertanggung jawab atas pemrosesan data oleh provider tersebut;
  periksa kebijakan provider Anda sebelum mengirim kode atau data
  sensitif. Jangan sertakan file yang berisi rahasia bila Anda tidak
  ingin isinya dikirim ke provider Anda.

### Kode pratinjau (preview) Anda sendiri

Fitur preview menjalankan HTML/CSS/JavaScript dari proyek Anda di
sandbox terpisah di perangkat Anda. Bila kode yang Anda tulis sendiri
menghubungi server tertentu (misalnya `fetch` ke API pilihan Anda),
koneksi itu dibuat oleh kode Anda ke tujuan yang Anda tentukan, bukan
oleh RScode ke server kami.

### Data yang tidak kami kumpulkan

Kami tidak mengumpulkan nama, email, nomor telepon, lokasi, kontak,
foto, audio, data keuangan/kesehatan, identifier perangkat untuk
pelacakan, atau data penggunaan/analitik. RScode tidak menampilkan
iklan dan tidak menjual atau membagikan data pribadi kepada pihak mana
pun. Izin Android yang diminta RScode hanya akses internet, yang
digunakan untuk koneksi ke provider AI pilihan Anda seperti dijelaskan
di atas.

### Anak-anak

RScode adalah alat pengembangan perangkat lunak dan tidak ditujukan
untuk anak-anak. Penggunaan provider AI pihak ketiga tunduk pada batas
usia provider tersebut.

### Keamanan

Karena data proyek Anda berada di perangkat Anda, keamanannya mengikuti
keamanan perangkat Anda (kunci layar, enkripsi perangkat, dan
sebagainya). Koneksi ke provider AI pada build rilis mewajibkan HTTPS
(traffic teks-jelas dinonaktifkan). Jaga API key Anda seperti kata
sandi: jangan membagikannya, dan cabut/ganti key di provider Anda bila
terduga bocor.

### Perubahan kebijakan

Bila RScode menambahkan fitur yang mengubah penanganan data (misalnya
akun, sinkronisasi cloud, atau analitik), kebijakan ini akan diperbarui
sebelum fitur tersebut dirilis, dan tanggal "terakhir diperbarui" di
atas akan berubah. Versi yang berlaku adalah versi yang diterbitkan di
`https://<DOMAIN>/rscode/privacy`.

### Kontak

Pertanyaan tentang kebijakan ini: `<EMAIL_KONTAK>`
(`<NAMA_DEVELOPER>`, pengembang RScode).

---

## English

# RScode Privacy Policy

Last updated: `<TANGGAL_BERLAKU>`

RScode is a mobile-first code editor app for Android developed by
`<NAMA_DEVELOPER>` ("we"). This policy explains what data RScode handles
and how that data is treated.

### Summary

- RScode has **no user accounts** and **operates no server** for your
  data.
- Your projects, files, settings, and local Git history are stored
  **only on your device**.
- RScode uses **no third-party analytics, advertising, or tracking**.
- The only network transmission RScode makes is to the **AI provider you
  configure yourself**, only when you use the AI panel and press send.

### Data stored on your device

RScode stores the following locally in the app's storage on your device:

- Project files and structure that you create or import;
- Recovery snapshots used for autosave;
- Editor settings (theme, font, tab size, word wrap);
- Local snapshot-based Git state (local commit history).

This data is not sent to us and we cannot access it. Deleting a project
in the app, clearing the app's data, or uninstalling RScode removes this
local data from your device. The project export feature produces a JSON
file that you save or share yourself; once exported, that file is
outside our control.

### The AI panel and your API key

The RScode AI panel is optional. To use it, you enter your own
OpenAI-compatible AI provider address (base URL), model name, and your
own API key.

- The API key, base URL, and model are kept only in the app's session
  storage (`sessionStorage`) for the duration of the session, not in
  permanent storage, and are never sent to us.
- When you send a message in the AI panel, RScode transmits directly
  from your device to the provider you configured: your message, the
  conversation history of that session, your project name and file path
  list, and — if you enable the "include active file" option — the
  contents of the active file (limited to 12,000 characters). Your API
  key is sent to that provider as an authorization credential, as the
  provider requires.
- This transmission happens only when you press send. RScode sends
  nothing to any AI provider in the background.
- Data received by the AI provider is governed by that provider's
  privacy policy and terms. We do not control and are not responsible
  for that provider's processing; review your provider's policy before
  sending code or sensitive data. Do not include files containing
  secrets if you do not want their contents sent to your provider.

### Your own preview code

The preview feature runs HTML/CSS/JavaScript from your project in an
isolated sandbox on your device. If code you wrote yourself contacts a
server (for example, a `fetch` call to an API of your choice), that
connection is made by your code to a destination you specified, not by
RScode to any server of ours.

### Data we do not collect

We do not collect your name, email address, phone number, location,
contacts, photos, audio, financial or health data, device identifiers
for tracking, or usage/analytics data. RScode shows no ads and does not
sell or share personal data with anyone. The only Android permission
RScode requests is internet access, used for the connection to your
chosen AI provider as described above.

### Children

RScode is a software development tool and is not directed at children.
Use of third-party AI providers is subject to those providers' age
requirements.

### Security

Because your project data lives on your device, its security follows
your device's security (screen lock, device encryption, and so on).
Connections to AI providers in release builds require HTTPS (cleartext
traffic is disabled). Treat your API key like a password: do not share
it, and revoke or rotate it with your provider if you suspect it has
leaked.

### Changes to this policy

If RScode adds features that change how data is handled (for example
accounts, cloud sync, or analytics), this policy will be updated before
those features are released, and the "last updated" date above will
change. The version in effect is the version published at
`https://<DOMAIN>/rscode/privacy`.

### Contact

Questions about this policy: `<EMAIL_KONTAK>`
(`<NAMA_DEVELOPER>`, developer of RScode).
