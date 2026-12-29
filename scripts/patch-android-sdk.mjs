// RScode CI Android SDK compatibility.
//
// Tauri CLI 2.13 generates compileSdk/targetSdk 37 and AndroidX dependencies
// that may require compiling against SDK 37, while the current GitHub Actions
// workflow installs platform android-36 (only the repo owner can change the
// workflow file). This script runs from Tauri's beforeBuildCommand, after
// `tauri android init` and before Gradle:
//
// 1. If platform 37 is already installed, keep generated SDK 37.
// 2. Else try installing platforms;android-37.0 + build-tools;37.0.0 with
//    sdkmanager (available in CI after setup-android). On success keep 37.
// 3. If installation is unavailable/fails, lower compile/target SDK to 36 as
//    a fallback so the build can still proceed with the installed platform.
//
// Set RSCODE_ANDROID_SDK to force a specific level (skips installation).

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function setGradleSdk(content, sdk) {
  if (!Number.isInteger(sdk) || sdk < 24 || sdk > 100) {
    throw new Error(`Invalid Android SDK level: ${sdk}`);
  }
  let patched = content;
  for (const key of ['compileSdk', 'targetSdk']) {
    patched = patched.replace(new RegExp(`(${key}\\s*=\\s*)\\d+`), `$1${sdk}`);
  }
  return patched;
}

export function patchGradleSdk(content, sdk) {
  if (!Number.isInteger(sdk) || sdk < 24 || sdk > 100) {
    throw new Error(`Invalid Android SDK level: ${sdk}`);
  }
  let patched = content;
  for (const key of ['compileSdk', 'targetSdk']) {
    patched = patched.replace(
      new RegExp(`(${key}\\s*=\\s*)\\d+`),
      (match, prefix) => {
        const current = Number(match.slice(prefix.length));
        return current > sdk ? `${prefix}${sdk}` : match;
      },
    );
  }
  return patched;
}

export function resolveSdk(env = process.env) {
  const raw = env.RSCODE_ANDROID_SDK;
  if (raw === undefined || raw === '') return 36;
  const sdk = Number(raw);
  if (!Number.isInteger(sdk) || sdk < 24 || sdk > 100) {
    throw new Error(`Invalid RSCODE_ANDROID_SDK value: ${raw}`);
  }
  return sdk;
}

export function platform37Installed(androidHome) {
  if (!androidHome) return false;
  return (
    existsSync(join(androidHome, 'platforms', 'android-37.0')) ||
    existsSync(join(androidHome, 'platforms', 'android-37'))
  );
}

function sdkmanagerCandidates(env) {
  const candidates = [];
  if (env.ANDROID_HOME) {
    candidates.push(
      join(env.ANDROID_HOME, 'cmdline-tools', 'latest', 'bin', 'sdkmanager'),
    );
  }
  candidates.push('sdkmanager');
  return candidates;
}

export function tryInstallPlatform37(env = process.env) {
  if (platform37Installed(env.ANDROID_HOME)) return true;
  for (const bin of sdkmanagerCandidates(env)) {
    try {
      console.log(`[rscode] Installing Android platform 37 via ${bin} ...`);
      execFileSync(
        bin,
        ['--sdk_root=' + (env.ANDROID_HOME ?? ''), 'platforms;android-37.0', 'build-tools;37.0.0'],
        { stdio: ['pipe', 'inherit', 'inherit'], timeout: 10 * 60 * 1000, input: 'y\n'.repeat(20) },
      );
      if (platform37Installed(env.ANDROID_HOME)) return true;
    } catch (error) {
      console.log(`[rscode] sdkmanager via ${bin} failed: ${error.message}`);
    }
  }
  return platform37Installed(env.ANDROID_HOME);
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const gradleFile = join(root, 'src-tauri/gen/android/app/build.gradle.kts');
  if (!existsSync(gradleFile)) {
    console.log('[rscode] Android project not generated yet; SDK patch skipped.');
    return;
  }
  const original = readFileSync(gradleFile, 'utf8');
  let patched;
  if (process.env.RSCODE_ANDROID_SDK) {
    const sdk = resolveSdk();
    patched = setGradleSdk(original, sdk);
    console.log(`[rscode] Forcing Android compile/target SDK ${sdk} (RSCODE_ANDROID_SDK).`);
  } else if (tryInstallPlatform37()) {
    patched = setGradleSdk(original, 37);
    console.log('[rscode] Android platform 37 available; keeping compile/target SDK 37.');
  } else {
    patched = patchGradleSdk(original, 36);
    console.log('[rscode] Platform 37 unavailable; lowering compile/target SDK to 36.');
  }
  if (patched !== original) writeFileSync(gradleFile, patched);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    const msg = String(error?.stack ?? error).replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
    console.log(`::error title=RScode beforeBuild ${name}::${msg}`);
    process.exit(1);
  }
}
