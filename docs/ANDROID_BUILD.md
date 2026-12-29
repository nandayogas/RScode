# Build Android RScode

## Debug APK

Debug APK memakai debug signing otomatis Android/Gradle. Tidak perlu dan tidak boleh memakai keystore rilis untuk debug.

Prasyarat lokal:

- Node.js 24 dan npm
- JDK 17
- Rust stable (Tauri 2.13 membutuhkan Rust 1.92+)
- Android SDK: platform-tools, platform Android yang diminta proyek hasil generate, build-tools, command-line tools, NDK side-by-side
- Environment: `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`

Target Rust Android:

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

Build arm64 debug (target kebanyakan HP Android modern):

```bash
npm ci
npm test
npm run build
npm run tauri android init
npm run tauri android build -- --debug --apk --target aarch64
```

APK hasil generate berada di bawah `src-tauri/gen/android/app/build/outputs/apk/`.

`src-tauri/gen/` adalah hasil generate Tauri dan di-gitignore di repo ini. Generate ulang di mesin/CI yang memiliki toolchain Android.

## CI

Workflow `.github/workflows/android-debug-apk.yml` membangun debug APK arm64 di GitHub Actions dan menguploadnya sebagai artifact `rscode-debug-apk` beserta `SHA256SUMS.txt`. Workflow tidak memakai secret signing apa pun.

## Release

Release signing memakai keystore milik pemilik proyek. Baca `docs/KEYSTORE.md`. Jangan commit atau membagikan keystore/password.
