import { describe, expect, it } from 'vitest';
import {
  buildCodebaseIndex,
  extractSymbols,
  formatContextForPrompt,
  isSecretPath,
  languageForPath,
  selectContext,
} from './context';

const files: Record<string, string> = {
  'src/auth.ts': 'export function loginUser(name: string) { return name; }\nexport class SessionStore {}\n',
  'src/cart.ts': 'export const addToCart = (item: string) => item;\nfunction totalCart() { return 0; }\n',
  'src/main.rs': 'pub fn run_app() {}\npub struct AppState {}\n',
  'README.md': '# Proyek\nlogin dan cart dijelaskan di sini.\n',
  '.env': 'API_KEY=rahasia',
  'android/release.keystore': 'binary-ish',
  'assets/logo.png': 'bukan teks',
  'src/huge.ts': 'x'.repeat(5000),
};

describe('codebase index', () => {
  it('indexes language, size, lines, and symbols', () => {
    const index = buildCodebaseIndex(files, { maxFileChars: 1000 });
    const auth = index.entries.find((entry) => entry.path === 'src/auth.ts');
    expect(auth).toMatchObject({ language: 'TypeScript', lineCount: 3 });
    expect(auth?.symbols).toContain('loginUser');
    expect(auth?.symbols).toContain('SessionStore');
    expect(index.entries.find((entry) => entry.path === 'src/main.rs')?.symbols).toEqual(
      expect.arrayContaining(['run_app', 'AppState']),
    );
    expect(languageForPath('src/App.tsx')).toBe('TypeScript React');
    expect(languageForPath('Dockerfile')).toBe('Dockerfile');
    expect(languageForPath('tanpa-ekstensi')).toBe('Text');
  });

  it('excludes secrets, binaries, and oversized files with reasons', () => {
    const index = buildCodebaseIndex(files, { maxFileChars: 1000 });
    expect(index.excluded).toEqual(expect.arrayContaining([
      { path: '.env', reason: 'secret' },
      { path: 'android/release.keystore', reason: 'secret' },
      { path: 'assets/logo.png', reason: 'binary' },
      { path: 'src/huge.ts', reason: 'too-large' },
    ]));
    expect(index.entries.map((entry) => entry.path)).not.toContain('.env');
    expect(isSecretPath('config/.env.local')).toBe(true);
    expect(isSecretPath('src/secret-utils.ts')).toBe(true);
    expect(isSecretPath('src/auth.ts')).toBe(false);
    const nul = buildCodebaseIndex({ 'a.txt': 'teks\u0000biner' });
    expect(nul.excluded).toEqual([{ path: 'a.txt', reason: 'binary' }]);
  });

  it('is bounded by file limit and symbol cap, and handles empty projects', () => {
    const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`f${i}.ts`, `export function fn${i}() {}`]));
    const index = buildCodebaseIndex(many, { maxFiles: 3 });
    expect(index.entries).toHaveLength(3);
    expect(index.excluded.filter((entry) => entry.reason === 'over-file-limit')).toHaveLength(7);
    expect(extractSymbols('function a() {}\nfunction b() {}\nfunction c() {}', 2)).toHaveLength(2);
    expect(buildCodebaseIndex({})).toMatchObject({ entries: [], excluded: [], totalChars: 0 });
    expect(extractSymbols('tidak ada deklarasi di sini')).toEqual([]);
  });
});

describe('context selection', () => {
  it('ranks by path/symbol/content relevance and boosts the active file', () => {
    const index = buildCodebaseIndex(files, { maxFileChars: 1000 });
    const selection = selectContext(index, files, 'perbaiki loginUser session', { charBudget: 4000 });
    expect(selection.snippets[0]?.path).toBe('src/auth.ts');
    expect(selection.snippets.map((snippet) => snippet.path)).not.toContain('src/cart.ts');
    const active = selectContext(index, files, 'sesuatu yang lain', { charBudget: 4000, activePath: 'src/cart.ts' });
    expect(active.snippets[0]?.path).toBe('src/cart.ts');
    expect(active.snippets[0]?.reasons).toContain('file aktif');
  });

  it('never exceeds the char budget, headers included, and marks truncation', () => {
    const big: Record<string, string> = {
      'a.ts': `export function alpha() {}\n${'a'.repeat(3000)}`,
      'b.ts': `export function beta() {}\n${'b'.repeat(3000)}`,
    };
    const index = buildCodebaseIndex(big);
    const selection = selectContext(index, big, 'alpha beta', { charBudget: 1200 });
    expect(selection.totalChars).toBeLessThanOrEqual(1200);
    expect(formatContextForPrompt(selection).length).toBe(selection.totalChars);
    expect(selection.snippets.some((snippet) => snippet.truncated)).toBe(true);
    expect(formatContextForPrompt(selection)).toContain('[dipotong]');
  });

  it('handles zero budget, empty query, and no matches without padding', () => {
    const index = buildCodebaseIndex(files, { maxFileChars: 1000 });
    expect(selectContext(index, files, 'login', { charBudget: 0 }).snippets).toEqual([]);
    const noMatch = selectContext(index, files, 'zzzzqqqq', { charBudget: 4000 });
    expect(noMatch.snippets).toEqual([]);
    expect(noMatch.omittedPaths.length).toBe(index.entries.length);
    const emptyQuery = selectContext(index, files, '', { charBudget: 4000, activePath: 'README.md' });
    expect(emptyQuery.snippets[0]?.path).toBe('README.md');
    expect(formatContextForPrompt(selectContext(index, files, 'zzzz', {}))).toBe('');
  });

  it('never selects excluded secret content even when the query matches it', () => {
    const index = buildCodebaseIndex(files, { maxFileChars: 1000 });
    const selection = selectContext(index, files, 'API_KEY rahasia env', { charBudget: 8000 });
    expect(formatContextForPrompt(selection)).not.toContain('rahasia');
    expect(selection.snippets.map((snippet) => snippet.path)).not.toContain('.env');
  });
});
