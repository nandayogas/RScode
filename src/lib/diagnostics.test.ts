import { describe, expect, it } from 'vitest';
import {
  analyzeFile, analyzeProject, findDefinitions, languageForPath, outlineSymbols, previewRename,
} from './diagnostics';

describe('diagnostics (bukan LSP)', () => {
  it('bahasa dari ekstensi', () => {
    expect(languageForPath('a/b.ts')).toBe('typescript');
    expect(languageForPath('x.rs')).toBe('rust');
    expect(languageForPath('x.py')).toBe('python');
    expect(languageForPath('x.md')).toBe('unknown');
  });

  it('sukses: kode seimbang tanpa diagnostik error', () => {
    const result = analyzeFile('src/app.ts', 'export function halo(nama: string) {\n  return `Halo ${nama}`;\n}\n');
    expect(result.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('gagal: kurung tidak ditutup + posisi', () => {
    const result = analyzeFile('a.js', 'function f() {\n  return (1 + 2;\n');
    expect(result.some((d) => d.code === 'unclosed-bracket' && d.line === 2)).toBe(true);
    const mismatched = analyzeFile('a.js', 'function f() {\n  return (1 + 2;\n}\n');
    expect(mismatched.some((d) => d.code === 'mismatched-bracket' && d.line === 3)).toBe(true);
  });

  it('gagal: kurung tutup tanpa pasangan dan string tidak ditutup', () => {
    expect(analyzeFile('a.js', 'const x = 1);\n').some((d) => d.code === 'unmatched-close')).toBe(true);
    expect(analyzeFile('a.js', "const s = 'halo;\n").some((d) => d.code === 'unterminated-string')).toBe(true);
  });

  it('edge: kurung di dalam string/komentar tidak dihitung', () => {
    const result = analyzeFile('a.js', 'const s = "(((";\n// }}}\nconst t = 1;\n');
    expect(result.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('JSON parse error dengan baris/kolom', () => {
    const result = analyzeFile('data.json', '{\n  "a": 1,\n  "b": }\n');
    expect(result).toHaveLength(1);
    expect(result[0]?.code).toBe('json-parse');
    expect(result[0]?.line).toBeGreaterThanOrEqual(3);
    expect(analyzeFile('ok.json', '{"a":1}')).toEqual([]);
    expect(analyzeFile('kosong.json', '  ')[0]?.code).toBe('json-empty');
  });

  it('duplikat deklarasi + TODO/FIXME info', () => {
    const result = analyzeFile('a.ts', 'const nilai = 1;\nconst nilai = 2;\n// TODO: rapikan\n// FIXME: bocor\n');
    expect(result.some((d) => d.code === 'duplicate-declaration' && d.line === 2)).toBe(true);
    expect(result.filter((d) => d.severity === 'info')).toHaveLength(2);
  });

  it('HTML tag tidak ditutup, void element aman', () => {
    const result = analyzeFile('index.html', '<main><p>halo<br><img src="x.png"></main>');
    expect(result.some((d) => d.code === 'html-mismatched-tag' || d.code === 'html-unclosed-tag')).toBe(true);
    expect(analyzeFile('ok.html', '<main><p>halo</p><br></main>')).toEqual([]);
  });

  it('Rust/Python dasar: outline + kurung', () => {
    expect(outlineSymbols('lib.rs', 'pub fn jalan() {}\nstruct Titik { x: i32 }\n').map((s) => s.name))
      .toEqual(['jalan', 'Titik']);
    expect(outlineSymbols('app.py', 'def halo():\n    pass\nclass Kotak:\n    pass\n').map((s) => s.kind))
      .toEqual(['function', 'class']);
    expect(analyzeFile('app.py', 'def f():\n    return [1, 2\n').some((d) => d.code === 'unclosed-bracket')).toBe(true);
  });

  it('outline ekspor dan go-to-definition lintas file', () => {
    const files = {
      'src/a.ts': 'export function hitung() { return 1; }\nexport class Mesin {}\n',
      'src/b.ts': 'import { hitung } from "./a";\nconst total = hitung();\n',
    };
    const outline = outlineSymbols('src/a.ts', files['src/a.ts']);
    expect(outline.map((s) => [s.name, s.exported])).toEqual([['hitung', true], ['Mesin', true]]);
    const defs = findDefinitions(files, 'hitung');
    expect(defs).toHaveLength(1);
    expect(defs[0]?.path).toBe('src/a.ts');
    expect(findDefinitions(files, 'tidakAda')).toEqual([]);
    expect(findDefinitions(files, 'bukan identifier!')).toEqual([]);
  });

  it('rename preview: hitungan per file, string tidak diubah', () => {
    const files = {
      'src/a.ts': 'export function hitung() { return 1; }\nconst label = "hitung";\n',
      'src/b.ts': 'const x = hitung() + hitung();\n',
      'README.md': 'hitung di dokumen tidak diubah',
    };
    const result = previewRename(files, 'hitung', 'kalkulasi');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.total).toBe(3);
      expect(result.perFile).toEqual({ 'src/a.ts': 1, 'src/b.ts': 2 });
      expect(result.files['src/a.ts']).toContain('"hitung"');
      expect(result.files['README.md']).toBe(files['README.md']);
    }
  });

  it('rename gagal: nama invalid/sama/tidak ditemukan', () => {
    expect(previewRename({ 'a.ts': 'const x = 1;' }, 'x', '1abc').ok).toBe(false);
    expect(previewRename({ 'a.ts': 'const x = 1;' }, 'x', 'x').ok).toBe(false);
    expect(previewRename({ 'a.ts': 'const x = 1;' }, 'y', 'z').ok).toBe(false);
  });

  it('analyzeProject menggabungkan semua file', () => {
    const result = analyzeProject({ 'a.js': '// TODO x\n', 'b.json': '{' });
    expect(result.map((d) => d.path)).toEqual(['a.js', 'b.json']);
  });
});
