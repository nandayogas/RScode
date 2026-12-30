import { describe, expect, it } from 'vitest';
import { checkRegexSafety, profileProject, scanProject } from './security';

describe('security scanner + profiler', () => {
  it('menemukan secret dan TIDAK membocorkan nilainya', () => {
    const secret = 'sk-1234567890abcdefghij';
    const findings = scanProject({
      'src/config.ts': `export const apiKey = "${secret}";\nconst token = 'abcdef123456';\n`,
    });
    expect(findings.some((f) => f.category === 'hardcoded-secret' && f.severity === 'high')).toBe(true);
    expect(JSON.stringify(findings)).not.toContain(secret);
    expect(JSON.stringify(findings)).not.toContain('abcdef123456');
  });

  it('pola berbahaya: eval, innerHTML, http, TODO', () => {
    const findings = scanProject({
      'src/app.js': [
        'eval(userInput);',
        'el.innerHTML = data;',
        'fetch("http://api.example.com/data");',
        'fetch("https://aman.example.com/");',
        'fetch("http://localhost:3000/dev");',
        '// TODO: validasi input',
      ].join('\n'),
    });
    const categories = findings.map((f) => f.category);
    expect(categories).toContain('dangerous-eval');
    expect(categories).toContain('xss-sink');
    expect(findings.filter((f) => f.category === 'insecure-http')).toHaveLength(1);
    expect(categories).toContain('todo');
    // Diurutkan severity: high dulu.
    expect(findings[0]?.severity).toBe('high');
  });

  it('kode bersih dan file biner tidak menghasilkan temuan', () => {
    expect(scanProject({ 'src/a.ts': 'export const x = 1;\n' })).toEqual([]);
    expect(scanProject({ 'logo.png': 'eval( http://x.example' })).toEqual([]);
    expect(scanProject({})).toEqual([]);
  });

  it('private key terdeteksi tanpa isi', () => {
    const findings = scanProject({ 'kunci.txt': '-----BEGIN PRIVATE KEY-----\nMIIB...\n' });
    expect(findings).toHaveLength(1);
    expect(findings[0]?.evidence).not.toContain('MIIB');
  });

  it('profiler: ukuran, baris, file terbesar, estimasi bundle', () => {
    const profile = profileProject({
      'index.html': '<h1>Halo</h1>\n',
      'src/main.js': 'const a = 1;\nconst b = 2;\n',
      'src/style.css': 'body { margin: 0; }\n',
      'README.md': '# Judul\n',
    });
    expect(profile.fileCount).toBe(4);
    expect(profile.totalLines).toBeGreaterThanOrEqual(5);
    expect(profile.bundleBytes).toBeGreaterThan(0);
    expect(profile.bundleBytes).toBeLessThan(profile.totalBytes);
    expect(profile.bundleGzipEstimate).toBeLessThan(profile.bundleBytes);
    expect(profile.largestFiles[0]?.bytes).toBeGreaterThanOrEqual(profile.largestFiles[1]?.bytes ?? 0);
    expect(profile.byExtension.map((e) => e.extension)).toContain('.js');
  });

  it('peringatan file besar/baris panjang dan regex lambat', () => {
    const profile = profileProject({
      'src/besar.js': 'x'.repeat(210_000),
      'src/regex.js': 'const pola = /(a+)+$/;\n',
    });
    expect(profile.warnings.some((w) => w.includes('File besar'))).toBe(true);
    expect(profile.warnings.some((w) => w.includes('Regex berisiko'))).toBe(true);
    expect(checkRegexSafety('(a+)+$').safe).toBe(false);
    expect(checkRegexSafety('^[a-z]+$').safe).toBe(true);
    expect(checkRegexSafety('a'.repeat(501)).safe).toBe(false);
  });
});
