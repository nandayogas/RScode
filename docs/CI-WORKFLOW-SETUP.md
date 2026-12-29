# Mengaktifkan CI APK di GitHub

Integrasi Muse tidak punya izin `workflows`, jadi file workflow tidak bisa
di-push oleh Muse (GitHub membalas 403). Pemilik repo perlu membuat file ini
sekali saja dari smartphone:

1. Buka repo RScode di GitHub, tab **Actions**.
2. Pilih **set up a workflow yourself** / **New workflow**.
3. Nama file: `android-debug-apk.yml` (path lengkapnya
   `.github/workflows/android-debug-apk.yml`).
4. Hapus isi contoh, lalu tempel seluruh isi
   `docs/android-debug-apk.workflow.yml` dari repo ini.
5. **Commit changes** ke branch `main`.
6. Workflow berjalan otomatis karena ada trigger push ke `main`, atau jalankan
   manual: **Actions > Android debug APK > Run workflow**.
7. Setelah hijau, unduh artifact `rscode-debug-apk`, ekstrak, instal APK-nya.

APK ini debug signing saja. Keystore rilis tidak dipakai dan tidak ada di repo.
