import { describe, expect, it } from 'vitest';
import {
  MARKETPLACE_CATALOG, addComment, applyShareImport, applySyncMessage, checkPrivacyPolicyUrl,
  compareSemver, compareVectorClocks, computeEntryChecksum, createCollabState, createShareBundle, deleteComment,
  detectShareConflicts, installEntry, isCompatible, loadMarketplaceState, makeLocalEdit,
  parseShareBundle, removeEntry, resolveComment, searchMarketplace, setEntryEnabled,
  themeCssVariables, validateMarketplaceEntry, type MarketplaceEntry,
} from './ecosystem';
import { defaultProject } from './fs';

describe('ecosystem: marketplace katalog lokal', () => {
  it('sukses: seluruh katalog bawaan valid + search/filter', () => {
    for (const entry of MARKETPLACE_CATALOG) {
      expect(validateMarketplaceEntry(entry).ok, entry.id).toBe(true);
    }
    expect(searchMarketplace(MARKETPLACE_CATALOG, 'senja').map((e) => e.id)).toEqual(['tema-senja']);
    expect(searchMarketplace(MARKETPLACE_CATALOG, '', 'template')).toHaveLength(3);
    expect(searchMarketplace(MARKETPLACE_CATALOG, 'tidak-ada-xyz')).toEqual([]);
    expect(compareSemver('0.2.0', '0.1.9')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('bukan', '1.0.0')).toBeNull();
    expect(isCompatible('0.1.0', '0.1.0')).toBe(true);
    expect(isCompatible('9.9.9', '0.1.0')).toBe(false);
  });

  it('gagal: checksum diubah, izin asing, tema tanpa aksen valid, minAppVersion invalid', () => {
    const theme = MARKETPLACE_CATALOG.find((e) => e.id === 'tema-senja') as MarketplaceEntry;
    const tampered = validateMarketplaceEntry({ ...theme, description: 'diubah diam-diam' });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.error).toContain('Checksum');
    expect(validateMarketplaceEntry({ ...theme, permissions: ['akses-semua-file'] }).ok).toBe(false);
    expect(validateMarketplaceEntry({ ...theme, theme: { accent: 'oranye' } }).ok).toBe(false);
    expect(validateMarketplaceEntry({ ...theme, minAppVersion: 'terbaru' }).ok).toBe(false);
    expect(validateMarketplaceEntry(null).ok).toBe(false);
  });

  it('state machine install/enable/disable/remove + kompatibilitas', () => {
    const theme = MARKETPLACE_CATALOG.find((e) => e.id === 'tema-samudra') as MarketplaceEntry;
    const installed = installEntry({}, theme);
    expect(installed.ok).toBe(true);
    if (!installed.ok) return;
    expect(installed.value[theme.id]?.status).toBe('installed-enabled');
    expect(installEntry(installed.value, theme).ok).toBe(false); // sudah terpasang
    const disabled = setEntryEnabled(installed.value, theme.id, false);
    expect(disabled.ok && disabled.value[theme.id]?.status).toBe('installed-disabled');
    if (!disabled.ok) return;
    expect(setEntryEnabled(disabled.value, theme.id, false).ok).toBe(false); // transisi tidak valid
    expect(setEntryEnabled({}, theme.id, true).ok).toBe(false); // belum terpasang
    const removed = removeEntry(disabled.value, theme.id);
    expect(removed.ok && removed.value).toEqual({});
    expect(removeEntry({}, theme.id).ok).toBe(false);

    const future: MarketplaceEntry = { ...theme, id: 'tema-masa-depan', minAppVersion: '9.9.9' };
    // checksum harus dihitung ulang agar lolos validasi sebelum cek kompatibilitas
    future.checksum = computeEntryChecksum(future);
    const incompatible = installEntry({}, future, '0.1.0');
    expect(incompatible.ok).toBe(false);
    if (!incompatible.ok) expect(incompatible.error).toContain('9.9.9');
  });

  it('tema menghasilkan CSS variable aksen; non-tema kosong; state rusak -> kosong', () => {
    const theme = MARKETPLACE_CATALOG.find((e) => e.id === 'tema-hutan') as MarketplaceEntry;
    expect(themeCssVariables(theme)).toEqual({ '--rscode-accent': '#16a34a' });
    const template = MARKETPLACE_CATALOG.find((e) => e.kind === 'template') as MarketplaceEntry;
    expect(themeCssVariables(template)).toEqual({});
    expect(loadMarketplaceState({ getItem: () => '{rusak' })).toEqual({});
    expect(loadMarketplaceState(null)).toEqual({});
  });
});

describe('ecosystem: komentar review', () => {
  it('sukses: tambah/resolve/hapus dengan jangkar file+baris', () => {
    const added = addComment([], { path: 'src/main.js', line: 3, author: 'Nanda', body: 'Periksa ini.' });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    const id = added.value[0]?.id ?? '';
    const resolved = resolveComment(added.value, id);
    expect(resolved.ok && resolved.value[0]?.resolved).toBe(true);
    if (!resolved.ok) return;
    const reopened = resolveComment(resolved.value, id, false);
    expect(reopened.ok && reopened.value[0]?.resolved).toBe(false);
    const deleted = deleteComment(added.value, id);
    expect(deleted.ok && deleted.value).toEqual([]);
  });
  it('gagal: path traversal, baris invalid, penulis/isi kosong, id asing', () => {
    expect(addComment([], { path: '../x', line: 1, author: 'a', body: 'b' }).ok).toBe(false);
    expect(addComment([], { path: 'a.js', line: 0, author: 'a', body: 'b' }).ok).toBe(false);
    expect(addComment([], { path: 'a.js', line: 1.5, author: 'a', body: 'b' }).ok).toBe(false);
    expect(addComment([], { path: 'a.js', line: 1, author: ' ', body: 'b' }).ok).toBe(false);
    expect(addComment([], { path: 'a.js', line: 1, author: 'a', body: '' }).ok).toBe(false);
    expect(resolveComment([], 'asing').ok).toBe(false);
    expect(deleteComment([], 'asing').ok).toBe(false);
  });
});

describe('ecosystem: share bundle + konflik impor', () => {
  it('sukses: round-trip, deteksi konflik, pilihan mine/theirs diterapkan', () => {
    const project = defaultProject();
    const comments = addComment([], { path: 'index.html', line: 1, author: 'Nanda', body: 'Halo.' });
    if (!comments.ok) throw new Error('komentar gagal');
    const bundle = createShareBundle({ project, comments: comments.value, author: 'Nanda' });
    expect(bundle.ok).toBe(true);
    if (!bundle.ok) return;
    const parsed = parseShareBundle(JSON.stringify(bundle.value));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const mine = { ...project.files, 'index.html': 'versi saya', 'hanya-saya.txt': 'tetap' };
    delete (mine as Record<string, string>)['README.md'];
    const report = detectShareConflicts(mine, parsed.value.project.files);
    expect(report.conflicts).toEqual(['index.html']);
    expect(report.added).toEqual(['README.md']);
    expect(report.onlyMine).toEqual(['hanya-saya.txt']);

    expect(applyShareImport(mine, parsed.value, {}).ok).toBe(false); // konflik belum dipilih
    const keepMine = applyShareImport(mine, parsed.value, { 'index.html': 'mine' });
    expect(keepMine.ok && keepMine.value.files['index.html']).toBe('versi saya');
    expect(keepMine.ok && keepMine.value.files['README.md']).toBe(project.files['README.md']);
    const keepTheirs = applyShareImport(mine, parsed.value, { 'index.html': 'theirs' });
    expect(keepTheirs.ok && keepTheirs.value.files['index.html']).toBe(project.files['index.html']);
  });

  it('gagal: checksum diubah, kind salah, author kosong, JSON rusak', () => {
    const bundle = createShareBundle({ project: defaultProject(), comments: [], author: 'Nanda' });
    if (!bundle.ok) throw new Error('bundle gagal');
    const tampered = { ...bundle.value, author: 'penyusup' };
    const rejected = parseShareBundle(JSON.stringify(tampered));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toContain('Checksum');
    expect(parseShareBundle('{"kind":"lain"}').ok).toBe(false);
    expect(parseShareBundle('{rusak').ok).toBe(false);
    expect(createShareBundle({ project: defaultProject(), comments: [], author: ' ' }).ok).toBe(false);
  });
});

describe('ecosystem: simulasi sinkronisasi (reducer murni)', () => {
  it('edit file berbeda dari dua aktor tergabung; duplikat diabaikan', () => {
    const base = createCollabState({ 'a.txt': 'awal' });
    const editA = makeLocalEdit(base, 'nanda', 'a.txt', 'dari nanda');
    const editB = makeLocalEdit(base, 'teman', 'b.txt', 'dari teman');
    if (!editA.ok || !editB.ok) throw new Error('edit gagal');
    const merged1 = applySyncMessage(editA.value.state, editB.value.message);
    expect(merged1.ok && merged1.value.applied).toBe(true);
    if (!merged1.ok) return;
    expect(merged1.value.state.files).toEqual({ 'a.txt': 'dari nanda', 'b.txt': 'dari teman' });
    const duplicate = applySyncMessage(merged1.value.state, editB.value.message);
    expect(duplicate.ok && duplicate.value.applied).toBe(false);
  });

  it('edit bersamaan file sama = konflik, isi lokal dipertahankan', () => {
    const base = createCollabState({ 'a.txt': 'awal' });
    const editA = makeLocalEdit(base, 'nanda', 'a.txt', 'versi nanda');
    const editB = makeLocalEdit(base, 'teman', 'a.txt', 'versi teman');
    if (!editA.ok || !editB.ok) throw new Error('edit gagal');
    const outcome = applySyncMessage(editA.value.state, editB.value.message);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.value.applied).toBe(false);
    expect(outcome.value.conflictPath).toBe('a.txt');
    expect(outcome.value.state.files['a.txt']).toBe('versi nanda');
    // edit lanjutan yang mendominasi (setelah melihat versi nanda) diterima
    const followUp = makeLocalEdit(editA.value.state, 'teman', 'a.txt', 'gabungan');
    if (!followUp.ok) throw new Error('edit lanjutan gagal');
    const accepted = applySyncMessage(editA.value.state, followUp.value.message);
    expect(accepted.ok && accepted.value.state.files['a.txt']).toBe('gabungan');
  });

  it('edge: hapus file, pesan invalid, perbandingan vector clock', () => {
    const base = createCollabState({ 'a.txt': 'awal' });
    const deletion = makeLocalEdit(base, 'nanda', 'a.txt', null);
    expect(deletion.ok && deletion.value.state.files).toEqual({});
    expect(makeLocalEdit(base, ' ', 'a.txt', 'x').ok).toBe(false);
    expect(makeLocalEdit(base, 'nanda', '../x', 'x').ok).toBe(false);
    expect(compareVectorClocks({ a: 2 }, { a: 1 })).toBe('dominates');
    expect(compareVectorClocks({ a: 1 }, { a: 1 })).toBe('equal');
    expect(compareVectorClocks({ a: 1 }, { b: 1 })).toBe('concurrent');
    expect(compareVectorClocks({ a: 1 }, { a: 2 })).toBe('dominated');
  });
});

describe('ecosystem: URL privacy policy', () => {
  it('kosong = peringatan Play; https valid; http/kredensial/rusak ditolak', () => {
    expect(checkPrivacyPolicyUrl('').status).toBe('empty');
    expect(checkPrivacyPolicyUrl('https://example.com/rscode/privacy')).toEqual({
      status: 'valid', url: 'https://example.com/rscode/privacy',
    });
    expect(checkPrivacyPolicyUrl('http://example.com/privacy').status).toBe('invalid');
    expect(checkPrivacyPolicyUrl('https://user:pass@example.com/privacy').status).toBe('invalid');
    expect(checkPrivacyPolicyUrl('bukan url').status).toBe('invalid');
  });
});
