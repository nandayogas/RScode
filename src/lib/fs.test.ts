import { describe, expect, it } from 'vitest';
import { createFile, createFolder, defaultProject, deleteEntry, isValidProjectState, normalizePath, renameEntry } from './fs';

describe('normalizePath', () => {
  it('accepts nested and unicode paths', () => {
    expect(normalizePath('src/komponen/☕-kopi.tsx')).toBe('src/komponen/☕-kopi.tsx');
  });
  it('rejects empty, absolute, and traversal paths', () => {
    expect(normalizePath('')).toBeNull();
    expect(normalizePath('/etc/passwd')).toBeNull();
    expect(normalizePath('../rahasia.txt')).toBeNull();
    expect(normalizePath('src/../../rahasia.txt')).toBeNull();
  });
});

describe('virtual filesystem', () => {
  it('creates nested files and implicit folders (success)', () => {
    const result = createFile(defaultProject(), 'src/fitur/baru.ts', 'export const x = 1;');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.files['src/fitur/baru.ts']).toContain('x = 1');
      expect(result.state.folders).toContain('src/fitur');
    }
  });
  it('rejects duplicate and empty names (failure)', () => {
    expect(createFile(defaultProject(), 'index.html').ok).toBe(false);
    expect(createFolder(defaultProject(), '   ').ok).toBe(false);
  });
  it('renames a folder and all children (edge)', () => {
    const result = renameEntry(defaultProject(), 'src', 'kode/utama');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.files['kode/utama/main.js']).toBeDefined();
  });
  it('deletes a folder recursively and validates imported state', () => {
    const result = deleteEntry(defaultProject(), 'src');
    expect(result.ok).toBe(true);
    if (result.ok) expect(Object.keys(result.state.files)).not.toContain('src/main.js');
    expect(isValidProjectState(defaultProject())).toBe(true);
    expect(isValidProjectState({ name: 'x', files: { '../evil': '' }, folders: [] })).toBe(false);
  });
});
