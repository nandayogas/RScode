/**
 * Local version control over the virtual filesystem (Phase 2).
 *
 * Honest scope: this is an original, snapshot-based local VCS that is
 * compatible with Git *in concept* (init/status/diff/stage/commit/branch).
 * It is NOT the real Git object format or protocol: no .git directory, no
 * clone/pull/push, no remotes, no merge. Snapshots are full file maps,
 * which is fine for small phone projects and keeps the model auditable.
 */
import { normalizePath } from './fs';

export interface GitCommit {
  id: string;
  message: string;
  parentId: string | null;
  branch: string;
  createdAt: string;
  /** Full snapshot of project files at this commit. */
  files: Record<string, string>;
}

export interface GitState {
  version: 1;
  initializedAt: string;
  currentBranch: string;
  /** Branch name -> head commit id (null = no commits yet on that branch). */
  branches: Record<string, string | null>;
  commits: GitCommit[];
  /** Staged changes: path -> new content, or null for a staged deletion. Null = nothing staged. */
  staged: Record<string, string | null> | null;
}

export type GitResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface StatusEntry {
  path: string;
  state: 'added' | 'modified' | 'deleted';
  staged: boolean;
}

function cloneGit(git: GitState): GitState {
  return {
    ...git,
    branches: { ...git.branches },
    commits: git.commits.map((commit) => ({ ...commit, files: { ...commit.files } })),
    staged: git.staged ? { ...git.staged } : null,
  };
}

/** Small deterministic hash (FNV-1a) for commit ids. Not cryptographic. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function initGit(now: Date = new Date()): GitState {
  return {
    version: 1,
    initializedAt: now.toISOString(),
    currentBranch: 'main',
    branches: { main: null },
    commits: [],
    staged: null,
  };
}

export function headCommit(git: GitState): GitCommit | null {
  const headId = git.branches[git.currentBranch] ?? null;
  if (!headId) return null;
  return git.commits.find((commit) => commit.id === headId) ?? null;
}

export function headFiles(git: GitState): Record<string, string> {
  return { ...(headCommit(git)?.files ?? {}) };
}

function branchHeadFiles(git: GitState, branch: string): Record<string, string> {
  const headId = git.branches[branch] ?? null;
  const commit = headId ? git.commits.find((entry) => entry.id === headId) : undefined;
  return { ...(commit?.files ?? {}) };
}

/** Working-tree status versus the current branch head snapshot. */
export function gitStatus(git: GitState, files: Record<string, string>): StatusEntry[] {
  const head = headFiles(git);
  const entries: StatusEntry[] = [];
  const paths = new Set([...Object.keys(head), ...Object.keys(files)]);
  for (const path of [...paths].sort()) {
    const inHead = Object.prototype.hasOwnProperty.call(head, path);
    const inWork = Object.prototype.hasOwnProperty.call(files, path);
    let state: StatusEntry['state'] | null = null;
    if (!inHead && inWork) state = 'added';
    else if (inHead && !inWork) state = 'deleted';
    else if (inHead && inWork && head[path] !== files[path]) state = 'modified';
    if (!state) continue;
    const stagedValue = git.staged && Object.prototype.hasOwnProperty.call(git.staged, path) ? git.staged[path] : undefined;
    const staged = stagedValue !== undefined && (inWork ? stagedValue === files[path] : stagedValue === null);
    entries.push({ path, state, staged });
  }
  return entries;
}

export function isClean(git: GitState, files: Record<string, string>): boolean {
  return gitStatus(git, files).length === 0;
}

/**
 * Stage changes. With no `paths`, stages every change versus head.
 * Staging a path with no change is a no-op for that path.
 */
export function stageFiles(git: GitState, files: Record<string, string>, paths?: string[]): GitState {
  const next = cloneGit(git);
  const head = headFiles(git);
  const targets = paths ?? gitStatus(git, files).map((entry) => entry.path);
  const staged: Record<string, string | null> = { ...(next.staged ?? {}) };
  for (const path of targets) {
    if (Object.prototype.hasOwnProperty.call(files, path)) {
      if (head[path] !== files[path]) staged[path] = files[path] ?? '';
      else delete staged[path];
    } else if (Object.prototype.hasOwnProperty.call(head, path)) {
      staged[path] = null;
    }
  }
  next.staged = Object.keys(staged).length ? staged : null;
  return next;
}

export function unstageAll(git: GitState): GitState {
  const next = cloneGit(git);
  next.staged = null;
  return next;
}

/** Commit staged changes onto the current branch. */
export function commitStaged(
  git: GitState,
  message: string,
  now: Date = new Date(),
): GitResult<{ git: GitState; commit: GitCommit }> {
  const cleanMessage = message.trim();
  if (!cleanMessage) return { ok: false, error: 'Pesan commit tidak boleh kosong.' };
  if (!git.staged || Object.keys(git.staged).length === 0) {
    return { ok: false, error: 'Tidak ada perubahan ter-stage. Stage dulu (git add).' };
  }
  const snapshot = headFiles(git);
  for (const [path, content] of Object.entries(git.staged)) {
    if (content === null) delete snapshot[path];
    else snapshot[path] = content;
  }
  const parent = headCommit(git);
  const createdAt = now.toISOString();
  const id = hashText(`${parent?.id ?? 'root'}\n${cleanMessage}\n${createdAt}\n${JSON.stringify(snapshot)}`);
  const commit: GitCommit = {
    id,
    message: cleanMessage,
    parentId: parent?.id ?? null,
    branch: git.currentBranch,
    createdAt,
    files: snapshot,
  };
  const next = cloneGit(git);
  next.commits = [...next.commits, commit];
  next.branches[next.currentBranch] = id;
  next.staged = null;
  return { ok: true, value: { git: next, commit } };
}

/** Commit history reachable from the current branch head, newest first. */
export function gitLog(git: GitState): GitCommit[] {
  const byId = new Map(git.commits.map((commit) => [commit.id, commit]));
  const history: GitCommit[] = [];
  let current = headCommit(git);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    history.push(current);
    current = current.parentId ? byId.get(current.parentId) ?? null : null;
  }
  return history;
}

const BRANCH_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

export function createBranch(git: GitState, name: string): GitResult<GitState> {
  const clean = name.trim();
  if (!BRANCH_NAME.test(clean) || clean.includes('..') || clean.endsWith('/') || clean.endsWith('.lock')) {
    return { ok: false, error: `Nama branch tidak valid: ${name}` };
  }
  if (Object.prototype.hasOwnProperty.call(git.branches, clean)) {
    return { ok: false, error: `Branch sudah ada: ${clean}` };
  }
  const next = cloneGit(git);
  next.branches[clean] = next.branches[next.currentBranch] ?? null;
  return { ok: true, value: next };
}

/**
 * Switch branch. Uncommitted changes are carried over when they do not touch
 * paths that differ between the two branch heads; otherwise the switch is
 * refused with a conflict warning and nothing changes.
 */
export function switchBranch(
  git: GitState,
  name: string,
  files: Record<string, string>,
): GitResult<{ git: GitState; files: Record<string, string>; carriedChanges: string[] }> {
  if (!Object.prototype.hasOwnProperty.call(git.branches, name)) {
    return { ok: false, error: `Branch tidak ditemukan: ${name}` };
  }
  if (name === git.currentBranch) return { ok: true, value: { git: cloneGit(git), files: { ...files }, carriedChanges: [] } };
  if (git.staged && Object.keys(git.staged).length > 0) {
    return { ok: false, error: 'Ada perubahan ter-stage. Commit atau unstage dulu sebelum pindah branch.' };
  }
  const currentHead = headFiles(git);
  const targetHead = branchHeadFiles(git, name);
  const dirty = gitStatus(git, files).map((entry) => entry.path);
  const conflicts = dirty.filter((path) => currentHead[path] !== targetHead[path]);
  if (conflicts.length > 0) {
    return {
      ok: false,
      error: `Konflik: perubahan belum commit pada ${conflicts.join(', ')} akan tertimpa branch ${name}. Commit dulu.`,
    };
  }
  const nextFiles = { ...targetHead };
  for (const path of dirty) {
    if (Object.prototype.hasOwnProperty.call(files, path)) nextFiles[path] = files[path] ?? '';
    else delete nextFiles[path];
  }
  const next = cloneGit(git);
  next.currentBranch = name;
  return { ok: true, value: { git: next, files: nextFiles, carriedChanges: dirty } };
}

/** Line-based unified-style diff for one file (LCS). Large files fall back to full replace. */
export function diffText(path: string, oldText: string | undefined, newText: string | undefined): string {
  if (oldText === newText) return '';
  const oldLines = oldText === undefined ? [] : oldText.split('\n');
  const newLines = newText === undefined ? [] : newText.split('\n');
  const header = `--- a/${path}\n+++ b/${path}\n`;
  if (oldLines.length * newLines.length > 400_000) {
    return `${header}@@ file besar: diff ringkas @@\n${oldLines.map((line) => `-${line}`).join('\n')}\n${newLines.map((line) => `+${line}`).join('\n')}\n`;
  }
  // LCS table.
  const dp: number[][] = Array.from({ length: oldLines.length + 1 }, () => new Array<number>(newLines.length + 1).fill(0));
  for (let i = oldLines.length - 1; i >= 0; i -= 1) {
    for (let j = newLines.length - 1; j >= 0; j -= 1) {
      dp[i]![j] = oldLines[i] === newLines[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const body: string[] = [`@@ -1,${oldLines.length} +1,${newLines.length} @@`];
  let i = 0;
  let j = 0;
  while (i < oldLines.length && j < newLines.length) {
    if (oldLines[i] === newLines[j]) {
      body.push(` ${oldLines[i]}`);
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      body.push(`-${oldLines[i]}`);
      i += 1;
    } else {
      body.push(`+${newLines[j]}`);
      j += 1;
    }
  }
  while (i < oldLines.length) body.push(`-${oldLines[i++]}`);
  while (j < newLines.length) body.push(`+${newLines[j++]}`);
  return `${header}${body.join('\n')}\n`;
}

/** Diff of the whole working tree versus the current branch head. Empty string when clean. */
export function diffWorkingTree(git: GitState, files: Record<string, string>): string {
  const head = headFiles(git);
  const paths = [...new Set([...Object.keys(head), ...Object.keys(files)])].sort();
  return paths.map((path) => diffText(path, head[path], files[path])).join('');
}

export function isValidGitState(value: unknown): value is GitState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<GitState>;
  if (candidate.version !== 1 || typeof candidate.currentBranch !== 'string') return false;
  if (!candidate.branches || typeof candidate.branches !== 'object' || Array.isArray(candidate.branches)) return false;
  if (!Object.prototype.hasOwnProperty.call(candidate.branches, candidate.currentBranch)) return false;
  if (!Array.isArray(candidate.commits)) return false;
  for (const commit of candidate.commits) {
    if (!commit || typeof commit.id !== 'string' || typeof commit.message !== 'string') return false;
    if (!commit.files || typeof commit.files !== 'object' || Array.isArray(commit.files)) return false;
    for (const [path, content] of Object.entries(commit.files)) {
      if (normalizePath(path) !== path || typeof content !== 'string') return false;
    }
  }
  if (candidate.staged !== null && (typeof candidate.staged !== 'object' || Array.isArray(candidate.staged))) return false;
  return true;
}
