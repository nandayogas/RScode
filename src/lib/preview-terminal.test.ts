import { describe, expect, it } from 'vitest';
import { defaultProject } from './fs';
import { buildPreviewDocument } from './preview';
import { runVirtualCommand } from './terminal';

describe('preview', () => {
  it('inlines project css and js', () => {
    const doc = buildPreviewDocument(defaultProject());
    expect(doc).toContain('Halo dari RScode');
    expect(doc).toContain('font-family');
    expect(doc).toContain('Diklik');
    expect(doc).not.toContain('src="src/main.js"');
  });
});

describe('virtual terminal', () => {
  it('lists, navigates, and creates entries', () => {
    const project = defaultProject();
    expect(runVirtualCommand(project, '', 'ls').output).toContain('index.html');
    const cd = runVirtualCommand(project, '', 'cd src');
    expect(cd.cwd).toBe('src');
    const made = runVirtualCommand(cd.state, cd.cwd, 'touch baru.txt');
    expect(made.state.files['src/baru.txt']).toBe('');
  });
  it('rejects traversal and unknown commands', () => {
    const project = defaultProject();
    expect(runVirtualCommand(project, '', 'cat ../secret').output).toContain('tidak ditemukan');
    expect(runVirtualCommand(project, '', 'rm -rf /').output).toContain('tidak dikenal');
  });
});
