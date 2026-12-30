/**
 * RScode Phase 3 — AI multi-file edit proposals with human approval.
 *
 * Flow: the AI (or a pasted/imported JSON) proposes create/modify/delete
 * changes with full file content. Nothing is applied automatically: the user
 * reviews a diff per file, approves a subset, and application is atomic —
 * if any approved change is invalid (path traversal, collision, stale base
 * content, secret file), nothing changes. Every apply/reject is recorded in
 * history with a pre-apply snapshot so it can be rolled back.
 */
import { normalizePath } from '../lib/fs';
import { diffText, hashText } from '../lib/git';
import { isSecretPath } from './context';

export type EditAction = 'create' | 'modify' | 'delete';

export interface ProposedChange {
  action: EditAction;
  path: string;
  /** Full new content for create/modify; absent for delete. */
  content?: string;
  /** Optional expected current content for modify/delete (stale check). */
  baseContent?: string;
}

export interface EditProposal {
  summary: string;
  changes: ProposedChange[];
}

export type ProposalParseResult =
  | { ok: true; proposal: EditProposal }
  | { ok: false; issues: string[] };

export const MAX_PROPOSAL_CHANGES = 50;
export const MAX_CHANGE_CONTENT_CHARS = 500_000;
export const MAX_EDIT_HISTORY = 20;

export const EDIT_PROPOSAL_INSTRUCTIONS = [
  'Jika pengguna meminta perubahan file, sertakan proposal edit terstruktur dalam blok ```json dengan format persis:',
  '{"summary":"ringkasan singkat","changes":[{"action":"create|modify|delete","path":"path/relatif","content":"isi file lengkap untuk create/modify","baseContent":"isi saat ini untuk modify/delete bila diketahui"}]}',
  'Aturan proposal: path relatif proyek tanpa ".." dan tanpa path absolut; content selalu isi file LENGKAP, bukan potongan/diff; jangan mengusulkan perubahan pada .env, keystore, atau file rahasia; proposal hanya diterapkan setelah pengguna menyetujui per file di UI RScode.',
].join('\n');

function extractJsonText(input: string): string {
  const fenced = input.match(/```(?:json)?\s*\n([\s\S]*?)```/);
  if (fenced?.[1]) return fenced[1].trim();
  const start = input.indexOf('{');
  const end = input.lastIndexOf('}');
  if (start !== -1 && end > start) return input.slice(start, end + 1);
  return input.trim();
}

/**
 * Parse a proposal from raw JSON, a markdown-fenced JSON block (typical AI
 * response), or an already-parsed object. Structural validation only;
 * use validateProposalAgainstFiles for collision/stale checks.
 */
export function parseEditProposal(input: string | unknown): ProposalParseResult {
  let data: unknown = input;
  if (typeof input === 'string') {
    if (!input.trim()) return { ok: false, issues: ['Proposal kosong.'] };
    try {
      data = JSON.parse(extractJsonText(input));
    } catch {
      return { ok: false, issues: ['Proposal bukan JSON valid. Minta AI mengulang dengan format proposal RScode.'] };
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, issues: ['Proposal harus berupa objek JSON {summary, changes}.'] };
  }
  const root = data as Record<string, unknown>;
  const issues: string[] = [];
  const summary = typeof root.summary === 'string' ? root.summary.trim().slice(0, 500) : '';
  if (!Array.isArray(root.changes) || root.changes.length === 0) {
    return { ok: false, issues: ['Proposal tidak berisi "changes" (array tidak kosong).'] };
  }
  if (root.changes.length > MAX_PROPOSAL_CHANGES) {
    issues.push(`Proposal berisi ${root.changes.length} perubahan; batas ${MAX_PROPOSAL_CHANGES} per proposal.`);
  }
  const changes: ProposedChange[] = [];
  const seenPaths = new Set<string>();
  root.changes.forEach((raw, index) => {
    const label = `changes[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      issues.push(`${label} bukan objek.`);
      return;
    }
    const change = raw as Record<string, unknown>;
    const action = change.action;
    if (action !== 'create' && action !== 'modify' && action !== 'delete') {
      issues.push(`${label}.action harus "create", "modify", atau "delete".`);
      return;
    }
    if (typeof change.path !== 'string' || !change.path.trim()) {
      issues.push(`${label}.path kosong.`);
      return;
    }
    const normalized = normalizePath(change.path);
    if (!normalized || normalized !== change.path.trim().replace(/\\/g, '/')) {
      issues.push(`${label}.path tidak valid atau mengandung traversal: ${change.path}`);
      return;
    }
    if (seenPaths.has(normalized)) {
      issues.push(`Path duplikat dalam proposal: ${normalized}`);
      return;
    }
    seenPaths.add(normalized);
    if (isSecretPath(normalized)) {
      issues.push(`Perubahan file rahasia ditolak: ${normalized}`);
      return;
    }
    const parsed: ProposedChange = { action, path: normalized };
    if (action === 'create' || action === 'modify') {
      if (typeof change.content !== 'string') {
        issues.push(`${label} (${normalized}) membutuhkan "content" berupa isi file lengkap.`);
        return;
      }
      if (change.content.length > MAX_CHANGE_CONTENT_CHARS) {
        issues.push(`${label} (${normalized}) melebihi batas ${MAX_CHANGE_CONTENT_CHARS} karakter.`);
        return;
      }
      parsed.content = change.content;
    }
    if (change.baseContent !== undefined) {
      if (typeof change.baseContent !== 'string') {
        issues.push(`${label}.baseContent harus string bila diisi.`);
        return;
      }
      parsed.baseContent = change.baseContent;
    }
    changes.push(parsed);
  });
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, proposal: { summary, changes } };
}

/** Check a parsed proposal against current files: collisions and stale bases. */
export function validateProposalAgainstFiles(
  proposal: EditProposal,
  files: Record<string, string>,
): string[] {
  const issues: string[] = [];
  for (const change of proposal.changes) {
    const exists = Object.prototype.hasOwnProperty.call(files, change.path);
    if (change.action === 'create' && exists) {
      issues.push(`create bertabrakan dengan file yang sudah ada: ${change.path}`);
    }
    if ((change.action === 'modify' || change.action === 'delete') && !exists) {
      issues.push(`${change.action} untuk file yang tidak ada: ${change.path}`);
    }
    if (exists && change.baseContent !== undefined && files[change.path] !== change.baseContent) {
      issues.push(`Isi file sudah berubah sejak proposal dibuat (stale): ${change.path}`);
    }
    if (change.action === 'modify' && exists && files[change.path] === change.content) {
      issues.push(`modify tidak mengubah apa pun: ${change.path}`);
    }
  }
  return issues;
}

export interface ProposalDiff {
  path: string;
  action: EditAction;
  diff: string;
}

export function buildProposalDiffs(
  proposal: EditProposal,
  files: Record<string, string>,
): ProposalDiff[] {
  return proposal.changes.map((change) => ({
    path: change.path,
    action: change.action,
    diff: diffText(
      change.path,
      change.action === 'create' ? undefined : files[change.path],
      change.action === 'delete' ? undefined : change.content,
    ),
  }));
}

export interface EditHistoryEntry {
  id: string;
  createdAt: string;
  kind: 'applied' | 'rejected';
  summary: string;
  applied: Array<{ action: EditAction; path: string }>;
  rejectedPaths: string[];
  /** Pre-apply content per applied path; null = file did not exist. */
  snapshotBefore: Record<string, string | null>;
  /** Post-apply content per applied path; null = file deleted. */
  snapshotAfter: Record<string, string | null>;
  rolledBackAt: string | null;
}

export type ApplyResult =
  | { ok: true; files: Record<string, string>; entry: EditHistoryEntry }
  | { ok: false; issues: string[] };

function makeEntry(
  kind: EditHistoryEntry['kind'],
  proposal: EditProposal,
  applied: ProposedChange[],
  rejectedPaths: string[],
  filesBefore: Record<string, string>,
  filesAfter: Record<string, string>,
  now: Date,
): EditHistoryEntry {
  const snapshotBefore: Record<string, string | null> = {};
  const snapshotAfter: Record<string, string | null> = {};
  for (const change of applied) {
    snapshotBefore[change.path] = Object.prototype.hasOwnProperty.call(filesBefore, change.path)
      ? filesBefore[change.path] ?? ''
      : null;
    snapshotAfter[change.path] = Object.prototype.hasOwnProperty.call(filesAfter, change.path)
      ? filesAfter[change.path] ?? ''
      : null;
  }
  const createdAt = now.toISOString();
  return {
    id: hashText(`${createdAt}\n${kind}\n${proposal.summary}\n${applied.map((c) => `${c.action}:${c.path}`).join(',')}`),
    createdAt,
    kind,
    summary: proposal.summary,
    applied: applied.map((change) => ({ action: change.action, path: change.path })),
    rejectedPaths,
    snapshotBefore,
    snapshotAfter,
    rolledBackAt: null,
  };
}

/**
 * Apply the approved subset atomically. Validation runs against the current
 * files first; any issue aborts the whole apply with files untouched.
 */
export function applyEditProposal(
  files: Record<string, string>,
  proposal: EditProposal,
  approvedPaths: readonly string[],
  now: Date = new Date(),
): ApplyResult {
  const approved = new Set(approvedPaths);
  const selected = proposal.changes.filter((change) => approved.has(change.path));
  if (selected.length === 0) {
    return { ok: false, issues: ['Tidak ada perubahan yang disetujui untuk diterapkan.'] };
  }
  const unknown = approvedPaths.filter((path) => !proposal.changes.some((change) => change.path === path));
  if (unknown.length > 0) {
    return { ok: false, issues: [`Path disetujui tidak ada di proposal: ${unknown.join(', ')}`] };
  }
  const issues = validateProposalAgainstFiles({ summary: proposal.summary, changes: selected }, files);
  if (issues.length > 0) return { ok: false, issues };

  const next = { ...files };
  for (const change of selected) {
    if (change.action === 'delete') delete next[change.path];
    else next[change.path] = change.content ?? '';
  }
  const rejectedPaths = proposal.changes.filter((change) => !approved.has(change.path)).map((change) => change.path);
  return { ok: true, files: next, entry: makeEntry('applied', proposal, selected, rejectedPaths, files, next, now) };
}

/** Record a rejection (whole proposal or the unapproved remainder). */
export function rejectEditProposal(
  proposal: EditProposal,
  rejectedPaths?: readonly string[],
  now: Date = new Date(),
): EditHistoryEntry {
  const paths = rejectedPaths && rejectedPaths.length > 0
    ? [...rejectedPaths]
    : proposal.changes.map((change) => change.path);
  return makeEntry('rejected', proposal, [], paths, {}, {}, now);
}

export type RollbackResult =
  | { ok: true; files: Record<string, string>; entry: EditHistoryEntry }
  | { ok: false; issues: string[] };

/**
 * Roll back an applied entry to its pre-apply snapshot. Refuses when a file
 * has been edited since the apply (current != snapshotAfter) unless forced,
 * so rollback never silently destroys newer manual work.
 */
export function rollbackEdit(
  files: Record<string, string>,
  entry: EditHistoryEntry,
  options: { force?: boolean; now?: Date } = {},
): RollbackResult {
  if (entry.kind !== 'applied') return { ok: false, issues: ['Hanya perubahan yang diterapkan yang bisa di-rollback.'] };
  if (entry.rolledBackAt) return { ok: false, issues: ['Perubahan ini sudah pernah di-rollback.'] };
  const conflicts: string[] = [];
  for (const { path } of entry.applied) {
    const current = Object.prototype.hasOwnProperty.call(files, path) ? files[path] ?? '' : null;
    if (current !== (entry.snapshotAfter[path] ?? null)) conflicts.push(path);
  }
  if (conflicts.length > 0 && !options.force) {
    return {
      ok: false,
      issues: [`File sudah diubah manual sejak apply, rollback ditolak: ${conflicts.join(', ')}. Gunakan rollback paksa bila yakin.`],
    };
  }
  const next = { ...files };
  for (const { path } of entry.applied) {
    const before = entry.snapshotBefore[path] ?? null;
    if (before === null) delete next[path];
    else next[path] = before;
  }
  return {
    ok: true,
    files: next,
    entry: { ...entry, rolledBackAt: (options.now ?? new Date()).toISOString() },
  };
}

export function appendEditHistory(
  history: readonly EditHistoryEntry[],
  entry: EditHistoryEntry,
  maxEntries = MAX_EDIT_HISTORY,
): EditHistoryEntry[] {
  return [entry, ...history.filter((item) => item.id !== entry.id)].slice(0, Math.max(1, maxEntries));
}

function isSnapshot(value: unknown): value is Record<string, string | null> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  return Object.entries(value).every(
    ([path, content]) => normalizePath(path) === path && (content === null || typeof content === 'string'),
  );
}

/** Validate persisted history (localStorage). Contains file contents, never API keys. */
export function isValidEditHistory(value: unknown): value is EditHistoryEntry[] {
  if (!Array.isArray(value)) return false;
  return value.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const candidate = entry as Partial<EditHistoryEntry>;
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.createdAt === 'string' &&
      (candidate.kind === 'applied' || candidate.kind === 'rejected') &&
      typeof candidate.summary === 'string' &&
      Array.isArray(candidate.applied) &&
      candidate.applied.every(
        (item) => item && typeof item === 'object'
          && (item.action === 'create' || item.action === 'modify' || item.action === 'delete')
          && typeof item.path === 'string' && normalizePath(item.path) === item.path,
      ) &&
      Array.isArray(candidate.rejectedPaths) &&
      isSnapshot(candidate.snapshotBefore) &&
      isSnapshot(candidate.snapshotAfter) &&
      (candidate.rolledBackAt === null || typeof candidate.rolledBackAt === 'string')
    );
  });
}
