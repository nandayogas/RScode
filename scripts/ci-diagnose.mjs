// CI diagnostics: surface Gradle failure reasons as GitHub annotations,
// because workflow logs are not publicly readable for this repository.
// Runs only in GitHub Actions; never fails the build by itself.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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
  if (!existsSync(join(androidDir, 'gradlew'))) {
    console.log('[rscode-diag] gradlew missing; skipping Gradle diagnostics.');
    return;
  }
  run('gradle-version', './gradlew', ['--version'], androidDir);
  run('buildSrc-compileKotlin', './gradlew', [':buildSrc:compileKotlin', '--stacktrace'], androidDir);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
