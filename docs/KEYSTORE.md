# Keystore Android RScode

## Aturan utama

Repo dan zip source RScode **tidak berisi** file keystore rilis, password, atau private key. Itu disengaja.

File keystore rilis adalah identitas penandatanganan aplikasi. Jangan disebar, jangan di-commit, dan jangan dikirim lewat chat. Siapa pun yang memegang file + password-nya dapat menandatangani APK seolah-olah dari pemilik aplikasi. Kehilangan keystore juga berbahaya: update aplikasi yang sudah terpasang/terbit umumnya harus ditandatangani dengan identitas yang sama.

Debug APK tidak membutuhkan keystore rilis. Android/Gradle memakai debug signing otomatis untuk build debug.

## Membuat keystore rilis milik sendiri

Prasyarat: JDK 17+ (`keytool` tersedia).

```bash
bash scripts/generate-keystore.sh
```

Default hasil: `~/rscode-release.jks`, alias `rscode`, RSA 4096, masa berlaku 10000 hari. Password diminta oleh `keytool` saat script berjalan dan tidak ditulis script ke file mana pun.

Opsi environment:

```bash
KEYSTORE_PATH="$HOME/aman/rscode-release.jks" KEY_ALIAS="rscode" bash scripts/generate-keystore.sh
```

Script menolak menimpa keystore yang sudah ada.

Setelah dibuat:

1. Backup terenkripsi di minimal dua tempat aman yang hanya kamu kendalikan.
2. Simpan password di password manager.
3. Jangan taruh file `.jks`/`.keystore` di dalam repo.
4. `.gitignore` proyek sudah mengecualikan `*.jks`, `*.keystore`, `keystore.properties`, dan `.env*` (kecuali `.env.example`).

## Menghubungkan ke proyek Android Tauri

Setelah toolchain Android siap dan proyek Android digenerate:

```bash
npm run tauri android init
cp keystore.properties.example src-tauri/gen/android/keystore.properties
```

Lalu edit `src-tauri/gen/android/keystore.properties` secara lokal: arahkan `storeFile` ke keystore milikmu dan isi password secara lokal. File itu gitignored.

Di `src-tauri/gen/android/app/build.gradle.kts`, pola signing config rilis yang umum adalah membaca `keystore.properties` bila file ada, lalu memakai signing config itu hanya untuk build type `release`. Periksa file hasil generate Tauri/Gradle di mesinmu sebelum mengubahnya, karena struktur hasil generate dapat berubah antar versi. Jangan hardcode password di Gradle.

Contoh pola (sesuaikan dengan file hasil generate):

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

Untuk CI rilis, simpan keystore sebagai secret terenkripsi di sistem CI dan decode hanya saat job berjalan; jangan upload sebagai artifact dan jangan commit hasil decode.
