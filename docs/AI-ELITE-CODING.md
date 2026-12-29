# AI Elite-Coding di RScode

RScode mengintegrasikan prinsip **elite-coding** langsung ke sistem AI-nya sendiri. Tujuannya bukan sekadar membuat AI menjawab pertanyaan coding, tetapi memaksa alur kerja yang disiplin: klasifikasikan tugas, aktifkan modul yang relevan, baca konteks sebelum menulis, buat rencana, hasilkan kode lengkap, verifikasi, lalu laporkan hasil dengan jujur.

## Atribusi dan lisensi

Integrasi ini terinspirasi oleh skill/workflow elite-coding dari:

- https://github.com/nandayogas/nayo7shitt
- Lisensi repo sumber: **MIT**

Implementasi di RScode adalah **tulisan orisinal** untuk arsitektur RScode. File, script, dan teks modul dari repo sumber tidak disalin verbatim ke RScode, dan script repo sumber tidak dijalankan sebagai bagian dari aplikasi.

## Lokasi implementasi

| File | Fungsi |
|---|---|
| `src/ai/eliteCoding.ts` | Definisi tipe tugas, dispatch modul, gerbang G1-G7, sanitasi konteks, dan pembangun system prompt. |
| `src/ai/eliteCoding.test.ts` | Unit test dispatch, fallback tipe tidak dikenal, konteks kosong, sanitasi konteks, dan isi system prompt. |
| `src/components/AiPanel.tsx` | Selector tipe tugas, daftar modul aktif, checklist G1-G7, konfigurasi provider, dan pengiriman system prompt ke provider. |
| `src/App.tsx` | Mengirim nama proyek, daftar file, file aktif, dan isi file aktif ke panel AI. |
| `src/styles.css` | Styling selector, chip modul, dan checklist gerbang evaluasi. |

## Tipe tugas dan dispatch modul

Pengguna memilih tipe tugas di panel AI:

| Tipe tugas | Fokus utama |
|---|---|
| `feature` | Judgment, reasoning, planning, research, coding, tools, workflows, security, evaluation. |
| `bugfix` | Judgment, reasoning, planning, coding, debugging, tools, security, evaluation. |
| `refactor` | Judgment, reasoning, planning, coding, tools, workflows, security, evaluation. |
| `review` | Judgment, reasoning, research, tools, security, evaluation. Review tidak mengaktifkan coding agar tetap read-only secara default. |
| `research` | Judgment, reasoning, planning, research, tools, security, evaluation. |
| `security` | Judgment, reasoning, planning, research, coding, debugging, tools, security, evaluation. |
| `quick-fix` | Judgment, reasoning, coding, debugging, tools, security, evaluation. |

Jika tipe tugas tidak dikenal, kosong, atau bukan string, RScode memakai fallback aman `feature` dan menyebut fallback itu di system prompt. Dispatch mengembalikan salinan objek modul agar pemanggil tidak dapat mengubah tabel dispatch global.

## Urutan kerja yang dipaksakan ke AI

System prompt yang dibangun `buildEliteSystemPrompt()` mewajibkan urutan:

1. **CLASSIFY** — tentukan tipe tugas dan risiko.
2. **LOAD** — aktifkan hanya modul yang relevan.
3. **READ** — baca file, konfigurasi, dan konteks yang ada sebelum mengubah apa pun.
4. **PLAN** — buat rencana kecil dengan kriteria selesai dan cara verifikasi.
5. **BUILD** — kerjakan solusi lengkap dalam scope yang disetujui.
6. **VERIFY** — uji kasus sukses, gagal, dan edge; catat hasil nyata.
7. **NOTE** — laporkan status, perubahan, cara menjalankan, cara tes, dan ketidakpastian.

Aturan pentingnya:

- Baca sebelum menulis.
- Jangan mengarang API, library, parameter, versi, path, atau hasil tes.
- Kode harus lengkap; skeleton/placeholder/TODO tidak boleh diserahkan sebagai hasil selesai kecuali pengguna meminta draf.
- Perubahan minimal dan dalam scope; fitur yang diminta tidak dihapus/disederhanakan tanpa persetujuan.
- Password, API key, private key, dan keystore tidak boleh diminta, ditampilkan, disimpan, atau disebarkan oleh AI.
- Jika tes/perintah tidak benar-benar dijalankan, statusnya **BELUM DITES**.
- Laporan akhir memakai format `Status / Diubah / Jalankan / Cara tes / Belum pasti`.

## Gerbang evaluasi G1-G7

Panel AI menampilkan checklist yang sama dengan yang dikirim di system prompt:

| Gerbang | Pemeriksaan |
|---|---|
| G1 Kompilasi/parse | Kode dan konfigurasi dapat diparse/dikompilasi tanpa error. |
| G2 Tes | Tes relevan dijalankan dan hasilnya dilaporkan apa adanya. |
| G3 Logika | Kasus sukses, gagal, dan edge diperiksa terhadap kebutuhan. |
| G4 Keamanan | Rahasia, izin, input, dan scope tindakan berada dalam batas aman. |
| G5 Kelengkapan scope | Semua bagian scope tahap ini selesai; yang ditunda disebut eksplisit. |
| G6 Kebersihan | Tidak ada sisa debug, file sampah, atau perubahan tak terkait. |
| G7 Dokumentasi | Cara menjalankan, menguji, dan batasan yang belum pasti terdokumentasi. |

Checklist ini adalah panduan evaluasi untuk AI dan pengguna. Pada Phase 1, checklist belum otomatis menandai hasil build/test dari terminal atau CI; pengguna/AI tetap harus melaporkan bukti nyata dan menulis **BELUM DITES** bila belum ada bukti.

## Konteks proyek dan keamanan prompt

Panel AI mengirim ke provider:

- system prompt elite-coding sesuai tipe tugas;
- nama proyek;
- daftar path file proyek, dibatasi maksimal 50 path;
- path file aktif bila opsi konteks aktif;
- isi file aktif maksimal 12.000 karakter bila opsi konteks aktif;
- riwayat chat dan prompt pengguna.

Nilai konteks seperti nama proyek dan path file disanitasi: karakter kontrol/newline diganti spasi dan panjangnya dibatasi. Ini mengurangi risiko path/nama proyek dipakai untuk menyisipkan instruksi palsu ke system prompt.

API key tetap hanya disimpan di `sessionStorage`, tidak di source code dan tidak di `localStorage`. Tanpa provider/API key, panel menampilkan status setup dan tidak membuat jawaban AI palsu.

## Cara menguji dari Android

1. Buka RScode atau frontend RScode di browser Android.
2. Masuk panel **AI**.
3. Pilih tipe tugas, misalnya **Bugfix**.
4. Pastikan chip modul berubah dan memuat **Debugging**, **Security**, dan **Evaluation**.
5. Pastikan checklist **G1-G7** terlihat.
6. Isi Base URL, model, dan API key provider OpenAI-compatible milik pengguna.
7. Kirim prompt coding dan periksa apakah jawaban mengikuti format `Status / Diubah / Jalankan / Cara tes / Belum pasti` serta tidak mengklaim tes yang tidak dijalankan.

Tes otomatis modul:

```bash
npm test
npm run build
```

Di Termux Android, jalankan perintah yang sama dari folder proyek setelah `npm ci`, sesuai `docs/DEVELOPMENT-ANDROID-ONLY.md`.

## Batasan Phase 1

- AI masih berupa chat provider OpenAI-compatible, belum agent multi-file otonom.
- AI belum menulis file proyek secara otomatis; perubahan file dengan diff/approval/rollback adalah fase berikutnya.
- Checklist G1-G7 belum terhubung otomatis ke hasil CI/terminal.
- Kualitas kepatuhan model terhadap system prompt bergantung pada provider/model yang dipilih pengguna; RScode menyediakan workflow dan konteks, bukan jaminan model selalu patuh.
