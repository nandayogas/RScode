import { describe, expect, it } from 'vitest';
import {
  commitStaged, createBranch, diffText, diffWorkingTree, gitLog, gitStatus,
  initGit, isClean, isValidGitState, stageFiles, switchBranch, unstageAll,
} from './git';

const t0 = new Date('2026-12-30T00:00:00.000Z');
const t1 = new Date('2026-12-30T01:00:00.000Z');

function committed(files: Record<string, string>, message = 'awal') {
  const git = stageFiles(initGit(t0), files);
  const result = commitStaged(git, message, t0);
  if (!result.ok) throw new Error(result.error);
  return result.value.git;
}

describe('git basics (local snapshot VCS)', () => {
  it('init -> stage -> commit -> clean status + log (success)', () => {
    const files = { 'index.html': '<h1>halo</h1>\n', 'src/main.js': 'console.log(1);\n' };
    let git = initGit(t0);
    expect(gitStatus(git, files)).toEqual([
      { path: 'index.html', state: 'added', staged: false },
      { path: 'src/main.js', state: 'added', staged: false },
    ]);
    git = stageFiles(git, files);
    expect(gitStatus(git, files).every((entry) => entry.staged)).toBe(true);
    const result = commitStaged(git, 'commit pertama', t0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(isClean(result.value.git, files)).toBe(true);
    expect(gitLog(result.value.git).map((c) => c.message)).toEqual(['commit pertama']);
    expect(result.value.commit.id).toMatch(/^[0-9a-f]{8}$/);
  });

  it('status detects modified/deleted; partial stage commits only staged (success)', () => {
    const git = committed({ 'a.txt': 'satu\n', 'b.txt': 'dua\n' });
    const work = { 'a.txt': 'satu diubah\n' };
    expect(gitStatus(git, work)).toEqual([
      { path: 'a.txt', state: 'modified', staged: false },
      { path: 'b.txt', state: 'deleted', staged: false },
    ]);
    const staged = stageFiles(git, work, ['a.txt']);
    const result = commitStaged(staged, 'ubah a saja', t1);
    expect(result.ok && result.value.commit.files).toEqual({ 'a.txt': 'satu diubah\n', 'b.txt': 'dua\n' });
  });

  it('commit without staged changes or message fails; unstage clears (failure)', () => {
    const git = initGit(t0);
    expect(commitStaged(git, 'kosong', t0).ok).toBe(false);
    const staged = stageFiles(git, { 'a.txt': 'x' });
    expect(commitStaged(staged, '   ', t0).ok).toBe(false);
    expect(commitStaged(unstageAll(staged), 'x', t0).ok).toBe(false);
  });

  it('diff shows added/removed/context lines and empty when clean (success/edge)', () => {
    const diff = diffText('a.txt', 'satu\ndua\ntiga\n', 'satu\nDUA\ntiga\nempat\n');
    expect(diff).toContain('--- a/a.txt');
    expect(diff).toContain('-dua');
    expect(diff).toContain('+DUA');
    expect(diff).toContain(' satu');
    expect(diffText('a.txt', 'sama', 'sama')).toBe('');
    const git = committed({ 'a.txt': 'satu\n' });
    expect(diffWorkingTree(git, { 'a.txt': 'satu\n' })).toBe('');
    expect(diffWorkingTree(git, { 'a.txt': 'lain\n', 'baru.txt': 'hi\n' })).toContain('+++ b/baru.txt');
  });

  it('branch create/switch restores snapshot; dirty non-conflicting changes carry over (success)', () => {
    let git = committed({ 'a.txt': 'main\n', 'shared.txt': 'sama\n' });
    const branched = createBranch(git, 'fitur');
    expect(branched.ok).toBe(true);
    if (!branched.ok) return;
    git = branched.value;
    const switched = switchBranch(git, 'fitur', { 'a.txt': 'main\n', 'shared.txt': 'sama\n' });
    expect(switched.ok).toBe(true);
    if (!switched.ok) return;
    git = switched.value.git;
    const work = { 'a.txt': 'fitur\n', 'shared.txt': 'sama\n' };
    const commit = commitStaged(stageFiles(git, work), 'kerja fitur', t1);
    if (!commit.ok) throw new Error(commit.error);
    git = commit.value.git;
    // Dirty change to shared.txt (identical on both branches) carries back to main.
    const back = switchBranch(git, 'main', { 'a.txt': 'fitur\n', 'shared.txt': 'edit lokal\n' });
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.files).toEqual({ 'a.txt': 'main\n', 'shared.txt': 'edit lokal\n' });
    expect(back.value.carriedChanges).toEqual(['shared.txt']);
    expect(gitLog(back.value.git)).toHaveLength(1);
  });

  it('switch with conflicting dirty change is refused; invalid branch names fail (failure/edge)', () => {
    let git = committed({ 'a.txt': 'main\n' });
    const branched = createBranch(git, 'fitur');
    if (!branched.ok) throw new Error(branched.error);
    git = branched.value;
    const toFitur = switchBranch(git, 'fitur', { 'a.txt': 'main\n' });
    if (!toFitur.ok) throw new Error(toFitur.error);
    git = toFitur.value.git;
    const commit = commitStaged(stageFiles(git, { 'a.txt': 'fitur\n' }), 'fitur', t1);
    if (!commit.ok) throw new Error(commit.error);
    git = commit.value.git;
    const conflict = switchBranch(git, 'main', { 'a.txt': 'belum commit\n' });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error).toContain('Konflik');
    expect(createBranch(git, 'fitur').ok).toBe(false);
    expect(createBranch(git, '../evil').ok).toBe(false);
    expect(createBranch(git, 'nama branch').ok).toBe(false);
    expect(switchBranch(git, 'tidak-ada', {}).ok).toBe(false);
  });

  it('validates persisted state shape', () => {
    const git = committed({ 'a.txt': 'x\n' });
    expect(isValidGitState(JSON.parse(JSON.stringify(git)) as unknown)).toBe(true);
    expect(isValidGitState(null)).toBe(false);
    expect(isValidGitState({ ...git, currentBranch: 'hantu' })).toBe(false);
    expect(isValidGitState({ ...git, commits: [{ id: 'x', message: 'm', files: { '../evil': '' } }] })).toBe(false);
  });
});
