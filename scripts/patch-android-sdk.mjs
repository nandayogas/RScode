// RScode CI compatibility patch.
//
// Tauri CLI 2.13 generates an Android project with compileSdk/targetSdk 37,
// while the current GitHub Actions workflow installs platform android-36
// (the workflow file can only be changed by the repo owner). This script runs
// from Tauri's beforeBuildCommand, after `tauri android init` and before
// Gradle, and lowers compile/target SDK to the installed platform.
//
// Set RSCODE_ANDROID_SDK=37 (or higher) once the workflow installs that
// platform; the patch then becomes a no-op and the generated SDK is kept.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const gradleFile = join(
    root,
    'src-tauri/gen/android/app/build.gradle.kts',
  );
  if (!existsSync(gradleFile)) {
    console.log('[rscode] Android project not generated yet; SDK patch skipped.');
    return;
  }
  const sdk = resolveSdk();
  const original = readFileSync(gradleFile, 'utf8');
  const patched = patchGradleSdk(original, sdk);
  if (patched === original) {
    console.log(`[rscode] Android compile/target SDK already <= ${sdk}; no patch needed.`);
    return;
  }
  writeFileSync(gradleFile, patched);
  console.log(`[rscode] Patched Android compile/target SDK to ${sdk} for CI platform compatibility.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
