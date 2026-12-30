import { describe, expect, it } from 'vitest';
import { buildDebugPlanPrompt, parseErrorTrace, summarizeAnalysis } from './debug';

describe('error trace parsing', () => {
  it('parses JS stack traces with project frame first', () => {
    const analysis = parseErrorTrace([
      "TypeError: Cannot read properties of undefined (reading 'nama')",
      '    at tampilkanProfil (src/profil.ts:42:18)',
      '    at node_modules/react/index.js:100:5',
      '    at main (src/main.ts:10:3)',
    ].join('\n'));
    expect(analysis.kind).toBe('javascript');
    expect(analysis.message).toContain('Cannot read properties');
    expect(analysis.frames).toHaveLength(3);
    expect(analysis.primaryFrame).toMatchObject({ file: 'src/profil.ts', line: 42, column: 18, functionName: 'tampilkanProfil' });
    expect(analysis.hints.join(' ')).toMatch(/null\/undefined/);
  });

  it('parses TypeScript compiler diagnostics', () => {
    const analysis = parseErrorTrace("src/app.ts(12,5): error TS2304: Cannot find name 'hitung'.");
    expect(analysis).toMatchObject({ kind: 'typescript' });
    expect(analysis.message).toContain('TS2304');
    expect(analysis.primaryFrame).toMatchObject({ file: 'src/app.ts', line: 12, column: 5 });
  });

  it('parses Rust compiler errors and panics', () => {
    const compile = parseErrorTrace([
      'error[E0308]: mismatched types',
      '  --> src/main.rs:10:5',
      '   | expected `i32`, found `&str`',
    ].join('\n'));
    expect(compile).toMatchObject({ kind: 'rust', message: 'mismatched types' });
    expect(compile.primaryFrame).toMatchObject({ file: 'src/main.rs', line: 10, column: 5 });

    const panic = parseErrorTrace("thread 'main' panicked at src/lib.rs:7:9:\nindex out of bounds");
    expect(panic.kind).toBe('rust');
    expect(panic.primaryFrame).toMatchObject({ file: 'src/lib.rs', line: 7 });
  });

  it('parses Gradle/Kotlin failures including dependency resolution', () => {
    const kotlin = parseErrorTrace('e: file:///home/user/app/MainActivity.kt:25:13 Unresolved reference: tombol');
    expect(kotlin).toMatchObject({ kind: 'gradle-kotlin' });
    expect(kotlin.primaryFrame).toMatchObject({ line: 25, column: 13 });
    expect(kotlin.primaryFrame?.file).toContain('MainActivity.kt');

    const gradle = parseErrorTrace([
      'FAILURE: Build failed with an exception.',
      "Execution failed for task ':app:compileDebugKotlin'.",
      '> Could not resolve all files for configuration \':app:debugCompileClasspath\'.',
    ].join('\n'));
    expect(gradle.kind).toBe('gradle-kotlin');
    expect(gradle.hints.join(' ')).toMatch(/Dependency Gradle/);
  });

  it('handles unknown, empty, and oversized input without throwing', () => {
    const unknown = parseErrorTrace('sesuatu yang aneh terjadi');
    expect(unknown).toMatchObject({ kind: 'unknown', frames: [], primaryFrame: null });
    expect(unknown.message).toContain('aneh');
    expect(parseErrorTrace('').message).toMatch(/tidak terdeteksi/);
    const huge = parseErrorTrace(`Error: boom\n${'x'.repeat(200_000)}`);
    expect(huge.truncated).toBe(true);
    expect(huge.frames.length).toBeLessThanOrEqual(50);
  });
});

describe('debug plan prompt', () => {
  it('builds an elite-coding plan: reproduce, root cause, minimal fix, verify, no auto-run', () => {
    const analysis = parseErrorTrace('TypeError: x is not a function\n    at jalan (src/app.ts:3:7)');
    const prompt = buildDebugPlanPrompt(analysis, { projectName: 'proyek-pertama', rawError: 'TypeError: x is not a function' });
    expect(prompt).toContain('Reproduksi');
    expect(prompt).toContain('Akar masalah');
    expect(prompt).toContain('Perbaikan minimal');
    expect(prompt).toContain('BELUM DITES');
    expect(prompt).toContain('tanpa persetujuan saya');
    expect(prompt).toContain('src/app.ts:3');
    expect(prompt).toContain('proposal edit JSON RScode');
    expect(summarizeAnalysis(analysis)).toContain('JavaScript');
  });
});
