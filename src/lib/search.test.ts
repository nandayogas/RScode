import { describe, expect, it } from 'vitest';
import { findInFiles, replaceAllInFiles, replaceOneInFiles } from './search';

const files = {
  'a.ts': 'const Foo = 1;\nconst fooBar = Foo + foo;\n',
  'b.md': '# Foo\nfoo foo\n',
};

describe('findInFiles', () => {
  it('finds across files with line/column (success)', () => {
    const result = findInFiles(files, 'foo');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.matches).toHaveLength(7);
    expect(result.matches[0]).toMatchObject({ path: 'a.ts', line: 1, column: 7, text: 'Foo' });
    expect(result.matches.at(-1)).toMatchObject({ path: 'b.md', line: 2, column: 5 });
  });
  it('case-sensitive and whole-word narrow results', () => {
    const cs = findInFiles(files, 'Foo', { caseSensitive: true });
    expect(cs.ok && cs.matches).toHaveLength(3);
    const ww = findInFiles(files, 'foo', { wholeWord: true });
    expect(ww.ok && ww.matches.every((m) => m.text.toLowerCase() === 'foo')).toBe(true);
    expect(ww.ok && ww.matches).toHaveLength(6); // excludes fooBar
  });
  it('regex search works; invalid regex and empty query fail (failure)', () => {
    const re = findInFiles(files, 'f.o', { regex: true });
    expect(re.ok && re.matches.length).toBeGreaterThan(0);
    const bad = findInFiles(files, '(', { regex: true });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain('Regex tidak valid');
    expect(findInFiles(files, '').ok).toBe(false);
  });
  it('zero-length regex matches do not hang (edge)', () => {
    const result = findInFiles({ 'x.txt': 'bbb' }, 'a*', { regex: true });
    expect(result.ok && result.matches).toHaveLength(0);
    expect(findInFiles({}, 'foo')).toEqual({ ok: true, matches: [] });
  });
});

describe('replace', () => {
  it('replace all returns new contents + counts, input untouched (success)', () => {
    const result = replaceAllInFiles(files, 'foo', 'baz', { wholeWord: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.totalReplacements).toBe(6);
    expect(result.perFile).toEqual({ 'a.ts': 3, 'b.md': 3 });
    expect(result.files['a.ts']).toContain('fooBar');
    expect(files['a.ts']).toContain('Foo');
  });
  it('regex replacement expands capture groups', () => {
    const result = replaceAllInFiles({ 'x.txt': 'halo dunia' }, '(\\w+) (\\w+)', '$2 $1', { regex: true });
    expect(result.ok && result.files['x.txt']).toBe('dunia halo');
  });
  it('replace one replaces only the targeted match; stale match fails (failure/edge)', () => {
    const found = findInFiles(files, 'foo', { wholeWord: true });
    if (!found.ok) throw new Error('search failed');
    const target = found.matches[1]!;
    const result = replaceOneInFiles(files, 'foo', 'qux', target, { wholeWord: true });
    expect(result.ok && result.totalReplacements).toBe(1);
    expect(result.ok && result.files[target.path]).toContain('qux');
    const stale = replaceOneInFiles(files, 'foo', 'qux', { path: 'a.ts', index: 0 }, { wholeWord: true });
    expect(stale.ok).toBe(false);
    expect(replaceOneInFiles(files, 'foo', 'qux', { path: 'nope.ts', index: 0 }).ok).toBe(false);
  });
});
