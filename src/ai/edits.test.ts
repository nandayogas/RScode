import { describe, expect, it } from 'vitest';
import {
  appendEditHistory,
  applyEditProposal,
  buildProposalDiffs,
  isValidEditHistory,
  parseEditProposal,
  rejectEditProposal,
  rollbackEdit,
  validateProposalAgainstFiles,
  type EditProposal,
} from './edits';

const files = { 'src/app.ts': 'export const versi = 1;\n', 'README.md': '# Lama\n' };
const proposal: EditProposal = {
  summary: 'Naikkan versi dan tambah util',
  changes: [
    { action: 'modify', path: 'src/app.ts', content: 'export const versi = 2;\n', baseContent: 'export const versi = 1;\n' },
    { action: 'create', path: 'src/util.ts', content: 'export const util = true;\n' },
    { action: 'delete', path: 'README.md', baseContent: '# Lama\n' },
  ],
};

describe('proposal parsing', () => {
  it('parses raw JSON, fenced AI JSON, and objects', () => {
    const json = JSON.stringify(proposal);
    expect(parseEditProposal(json)).toMatchObject({ ok: true, proposal: { summary: proposal.summary } });
    expect(parseEditProposal(`Berikut proposalnya:\n\`\`\`json\n${json}\n\`\`\`\nSelesai.`).ok).toBe(true);
    expect(parseEditProposal(proposal).ok).toBe(true);
  });

  it('rejects invalid JSON and malformed structures with issues', () => {
    expect(parseEditProposal('bukan json sama sekali')).toMatchObject({ ok: false });
    expect(parseEditProposal('')).toMatchObject({ ok: false });
    expect(parseEditProposal({ summary: 'x', changes: [] })).toMatchObject({ ok: false });
    expect(parseEditProposal({ changes: [{ action: 'rename', path: 'a.ts' }] })).toMatchObject({ ok: false });
    expect(parseEditProposal({ changes: [{ action: 'create', path: 'a.ts' }] }).ok).toBe(false); // no content
    expect(parseEditProposal({ changes: [
      { action: 'create', path: 'a.ts', content: 'x' },
      { action: 'create', path: 'a.ts', content: 'y' },
    ] }).ok).toBe(false); // duplicate path
  });

  it('rejects path traversal, absolute paths, and secret files', () => {
    for (const path of ['../evil.ts', 'src/../../evil.ts', '/etc/passwd', 'C:\\evil.ts', '.env', 'release.keystore']) {
      const result = parseEditProposal({ changes: [{ action: 'create', path, content: 'x' }] });
      expect(result.ok, path).toBe(false);
    }
  });
});

describe('proposal validation and diffs', () => {
  it('detects collision, missing target, stale base, and no-op modify', () => {
    expect(validateProposalAgainstFiles(proposal, files)).toEqual([]);
    expect(validateProposalAgainstFiles(
      { summary: '', changes: [{ action: 'create', path: 'src/app.ts', content: 'x' }] }, files,
    ).join(' ')).toMatch(/bertabrakan/);
    expect(validateProposalAgainstFiles(
      { summary: '', changes: [{ action: 'delete', path: 'tidak-ada.ts' }] }, files,
    ).join(' ')).toMatch(/tidak ada/);
    expect(validateProposalAgainstFiles(
      { summary: '', changes: [{ action: 'modify', path: 'src/app.ts', content: 'baru', baseContent: 'sudah berubah' }] }, files,
    ).join(' ')).toMatch(/stale/);
    expect(validateProposalAgainstFiles(
      { summary: '', changes: [{ action: 'modify', path: 'src/app.ts', content: files['src/app.ts'] }] }, files,
    ).join(' ')).toMatch(/tidak mengubah/);
  });

  it('builds per-file diffs for create/modify/delete', () => {
    const diffs = buildProposalDiffs(proposal, files);
    expect(diffs.map((diff) => diff.action)).toEqual(['modify', 'create', 'delete']);
    expect(diffs[0]?.diff).toContain('-export const versi = 1;');
    expect(diffs[0]?.diff).toContain('+export const versi = 2;');
    expect(diffs[1]?.diff).toContain('+export const util = true;');
    expect(diffs[2]?.diff).toContain('-# Lama');
  });
});

describe('apply, reject, rollback', () => {
  it('applies only the approved subset and records history snapshots', () => {
    const result = applyEditProposal(files, proposal, ['src/app.ts', 'src/util.ts'], new Date('2026-12-30T00:00:00Z'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.files['src/app.ts']).toContain('versi = 2');
    expect(result.files['src/util.ts']).toContain('util');
    expect(result.files['README.md']).toBe('# Lama\n'); // not approved, untouched
    expect(files['src/app.ts']).toContain('versi = 1'); // input not mutated
    expect(result.entry).toMatchObject({ kind: 'applied', rejectedPaths: ['README.md'] });
    expect(result.entry.snapshotBefore['src/util.ts']).toBeNull();
    expect(result.entry.snapshotAfter['src/app.ts']).toContain('versi = 2');
  });

  it('is atomic: one invalid approved change blocks everything', () => {
    const stale: EditProposal = {
      summary: 'stale',
      changes: [
        { action: 'create', path: 'baru.ts', content: 'x' },
        { action: 'modify', path: 'src/app.ts', content: 'y', baseContent: 'bukan isi sekarang' },
      ],
    };
    const result = applyEditProposal(files, stale, ['baru.ts', 'src/app.ts']);
    expect(result.ok).toBe(false);
    expect(files).not.toHaveProperty('baru.ts');
    expect(applyEditProposal(files, proposal, []).ok).toBe(false);
    expect(applyEditProposal(files, proposal, ['path/asing.ts']).ok).toBe(false);
  });

  it('rolls back to the pre-apply snapshot, refusing after manual edits unless forced', () => {
    const applied = applyEditProposal(files, proposal, ['src/app.ts', 'src/util.ts', 'README.md']);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const rolled = rollbackEdit(applied.files, applied.entry);
    expect(rolled.ok).toBe(true);
    if (rolled.ok) {
      expect(rolled.files).toEqual(files);
      expect(rolled.entry.rolledBackAt).not.toBeNull();
      expect(rollbackEdit(rolled.files, rolled.entry).ok).toBe(false); // double rollback
    }
    const manuallyEdited = { ...applied.files, 'src/app.ts': 'edit manual\n' };
    expect(rollbackEdit(manuallyEdited, applied.entry).ok).toBe(false);
    const forced = rollbackEdit(manuallyEdited, applied.entry, { force: true });
    expect(forced.ok).toBe(true);
    if (forced.ok) expect(forced.files).toEqual(files);
  });

  it('records rejections and bounds/validates persisted history', () => {
    const rejected = rejectEditProposal(proposal);
    expect(rejected).toMatchObject({ kind: 'rejected', applied: [] });
    expect(rejected.rejectedPaths).toHaveLength(3);
    expect(rollbackEdit(files, rejected).ok).toBe(false);

    let history = appendEditHistory([], rejected);
    for (let i = 0; i < 30; i += 1) {
      history = appendEditHistory(history, rejectEditProposal({ summary: `s${i}`, changes: proposal.changes }, undefined, new Date(2026, 0, 1, 0, 0, i)));
    }
    expect(history.length).toBeLessThanOrEqual(20);
    expect(isValidEditHistory(history)).toBe(true);
    expect(isValidEditHistory([{ id: 1 }])).toBe(false);
    expect(isValidEditHistory('bukan array')).toBe(false);
    expect(JSON.stringify(history)).not.toContain('sk-');
  });
});
