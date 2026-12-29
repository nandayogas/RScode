// CI diagnostics: surface Gradle failure reasons as GitHub annotations,
// because workflow logs are not publicly readable for this repository.
// Runs only in GitHub Actions; never fails the build by itself.

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function escapeWorkflowCommand(text) {
  return text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
}

export function errorTail(output, maxLines = 25) {
  const lines = output.split('\n').filter((l) => l.trim() !== '');
  const start = lines.findIndex((l) => /FAILURE|What went wrong|Could not|error:/i.test(l));
  const slice = start >= 0 ? lines.slice(start, start + maxLines) : lines.slice(-maxLines);
  return slice.join('\n');
}

function run(label, bin, args, cwd) {
  try {
    const out = execFileSync(bin, args, {
      cwd,
      encoding: 'utf8',
      timeout: 8 * 60 * 1000,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    console.log(`[rscode-diag] ${label}: OK`);
    return out;
  } catch (error) {
    const out = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
    console.log(`[rscode-diag] ${label}: FAILED`);
    console.log(`::error title=RScode ${label}::${escapeWorkflowCommand(errorTail(out))}`);
    return out;
  }
}

function main() {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const androidDir = join(root, 'src-tauri/gen/android');
  console.log(
    `[rscode-diag] java=${process.env.JAVA_HOME ?? '?'} android=${process.env.ANDROID_HOME ?? '?'} ndk=${process.env.NDK_HOME ?? '?'}`,
  );
  run('java-version', 'java', ['-version'], root);
  // NOTE: do not wrap gradlew; Tauri may invoke it via sh, which breaks a
  // Python wrapper and fails the build before Rust compilation (CI run #5/#6).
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


export const WRAPPER_MARKER = 'rscode-ci-gradle-wrapper';

export function gradleWrapperSource() {
  return `#!/usr/bin/env python3
# ${WRAPPER_MARKER}: captures Gradle output and emits it as a GitHub
# annotation on failure, since workflow logs are not publicly readable.
import subprocess, sys, os
real = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'gradlew.real')
proc = subprocess.run([real] + sys.argv[1:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
sys.stdout.write(proc.stdout)
if proc.returncode != 0:
    lines = [l for l in proc.stdout.splitlines() if l.strip()]
    start = next((i for i, l in enumerate(lines) if 'FAILURE' in l or 'What went wrong' in l), max(0, len(lines) - 30))
    tail = '\\n'.join(lines[start:start + 30])
    esc = tail.replace('%', '%25').replace('\\r', '%0D').replace('\\n', '%0A')
    print(f'::error title=RScode Gradle assemble::{esc}')
sys.exit(proc.returncode)
`;
}

export function installGradleWrapper(androidDir) {
  const gradlew = join(androidDir, 'gradlew');
  const real = join(androidDir, 'gradlew.real');
  if (!existsSync(gradlew)) {
    console.log('[rscode-diag] gradlew missing; skipping wrapper.');
    return false;
  }
  if (readFileSync(gradlew, 'utf8').includes(WRAPPER_MARKER)) return true;
  renameSync(gradlew, real);
  writeFileSync(gradlew, gradleWrapperSource());
  chmodSync(gradlew, 0o755);
  chmodSync(real, 0o755);
  console.log('[rscode-diag] Gradle output wrapper installed.');
  return true;
}
