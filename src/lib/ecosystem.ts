/**
 * Ecosystem foundations (Phase 6 increment): local marketplace catalog,
 * collaboration share bundles + review comments, and a pure sync-message
 * reducer simulation.
 *
 * Honest scope: the catalog is bundled/local (no marketplace server, no
 * signing authority, no payments), collaboration is file-based bundle
 * exchange plus a *local simulation* of sync messages. Real-time
 * multi-user collaboration, shared workspaces, team permissions, and
 * shared AI sessions need a server — contract in
 * docs/COLLABORATION-CONTRACT.md, marked BELUM DITES. Nothing here fakes
 * a remote peer or a server response.
 */
import { isValidProjectState, normalizePath, type ProjectState } from './fs';
import { hashText } from './git';

export type EcoResult<T> = { ok: true; value: T } | { ok: false; error: string };

function fail<T>(error: string): EcoResult<T> {
  return { ok: false, error };
}

/** Keep in sync with package.json "version". */
export const APP_VERSION = '0.1.0';

// ---------------------------------------------------------------------------
// Semver compatibility
// ---------------------------------------------------------------------------

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.]+))?$/;

export function parseSemver(value: string): [number, number, number] | null {
  const match = SEMVER_RE.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** -1 / 0 / 1, or null when either side is not simple semver. */
export function compareSemver(a: string, b: string): number | null {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left[i]! !== right[i]!) return left[i]! < right[i]! ? -1 : 1;
  }
  return 0;
}

export function isCompatible(minAppVersion: string, appVersion: string = APP_VERSION): boolean {
  const compared = compareSemver(appVersion, minAppVersion);
  return compared !== null && compared >= 0;
}

// ---------------------------------------------------------------------------
// Marketplace local catalog
// ---------------------------------------------------------------------------

export type MarketplaceKind = 'extension' | 'theme' | 'template';

export interface ThemeTokens {
  /** Accent color applied as the --rscode-accent CSS variable. */
  accent: string;
}

export interface MarketplaceEntry {
  id: string;
  kind: MarketplaceKind;
  name: string;
  version: string;
  description: string;
  author: string;
  /** Minimum RScode version required. */
  minAppVersion: string;
  /** Declared permissions (shown before install; extensions reuse plugin allowlist). */
  permissions: string[];
  /** FNV-1a integrity checksum over the entry payload. Not a signature. */
  checksum: string;
  theme?: ThemeTokens;
  /** For kind=template: id in src/lib/templates.ts. For extension: plugin id. */
  refId?: string;
}

type EntryPayload = Omit<MarketplaceEntry, 'checksum'>;

export function computeEntryChecksum(entry: EntryPayload): string {
  return hashText(JSON.stringify({
    id: entry.id,
    kind: entry.kind,
    name: entry.name,
    version: entry.version,
    description: entry.description,
    author: entry.author,
    minAppVersion: entry.minAppVersion,
    permissions: entry.permissions,
    theme: entry.theme ?? null,
    refId: entry.refId ?? null,
  }));
}

const ENTRY_ID_RE = /^[a-z][a-z0-9-]{2,63}$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const MARKETPLACE_PERMISSIONS = ['read-file-names', 'notify', 'apply-theme', 'add-template-files'] as const;

export function validateMarketplaceEntry(value: unknown): EcoResult<MarketplaceEntry> {
  if (!value || typeof value !== 'object') return fail('Entri marketplace harus berupa objek.');
  const candidate = value as Partial<MarketplaceEntry>;
  if (typeof candidate.id !== 'string' || !ENTRY_ID_RE.test(candidate.id)) {
    return fail(`ID entri tidak valid: ${String(candidate.id)}`);
  }
  if (candidate.kind !== 'extension' && candidate.kind !== 'theme' && candidate.kind !== 'template') {
    return fail(`Jenis entri tidak dikenal: ${String(candidate.kind)}`);
  }
  if (typeof candidate.name !== 'string' || !candidate.name.trim() || candidate.name.length > 80) {
    return fail('Nama entri wajib diisi (maks 80 karakter).');
  }
  if (typeof candidate.version !== 'string' || !parseSemver(candidate.version)) {
    return fail(`Versi entri harus semver sederhana: ${String(candidate.version)}`);
  }
  if (typeof candidate.minAppVersion !== 'string' || !parseSemver(candidate.minAppVersion)) {
    return fail(`minAppVersion harus semver sederhana: ${String(candidate.minAppVersion)}`);
  }
  if (typeof candidate.description !== 'string' || candidate.description.length > 500) {
    return fail('Deskripsi entri tidak valid (maks 500 karakter).');
  }
  if (typeof candidate.author !== 'string' || !candidate.author.trim() || candidate.author.length > 80) {
    return fail('Author entri wajib diisi (maks 80 karakter).');
  }
  if (!Array.isArray(candidate.permissions)) return fail('permissions harus berupa array.');
  for (const permission of candidate.permissions) {
    if (!(MARKETPLACE_PERMISSIONS as readonly string[]).includes(permission as string)) {
      return fail(`Izin tidak dikenal/ditolak: ${String(permission)}. Allowlist: ${MARKETPLACE_PERMISSIONS.join(', ')}.`);
    }
  }
  if (candidate.kind === 'theme') {
    if (!candidate.theme || typeof candidate.theme.accent !== 'string' || !HEX_COLOR_RE.test(candidate.theme.accent)) {
      return fail('Tema wajib punya warna aksen hex #rrggbb yang valid.');
    }
  }
  if ((candidate.kind === 'template' || candidate.kind === 'extension')
    && (typeof candidate.refId !== 'string' || !ENTRY_ID_RE.test(candidate.refId))) {
    return fail(`Entri ${candidate.kind} wajib punya refId yang valid.`);
  }
  if (typeof candidate.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(candidate.checksum)) {
    return fail('Checksum entri hilang/format salah.');
  }
  const entry = candidate as MarketplaceEntry;
  if (computeEntryChecksum(entry) !== entry.checksum) {
    return fail(`Checksum entri ${entry.id} tidak cocok: katalog rusak atau diubah. Pemasangan ditolak.`);
  }
  return { ok: true, value: { ...entry, permissions: [...entry.permissions] } };
}

function catalogEntry(payload: EntryPayload): MarketplaceEntry {
  return { ...payload, checksum: computeEntryChecksum(payload) };
}

/** Bundled local catalog. No network marketplace/signing/payments yet. */
export const MARKETPLACE_CATALOG: MarketplaceEntry[] = [
  catalogEntry({
    id: 'ext-daftar-file', kind: 'extension', name: 'Daftar File Proyek', version: '1.0.0',
    description: 'Plugin sandbox yang menampilkan nama file proyek lewat bridge berizin.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['read-file-names'], refId: 'daftar-file',
  }),
  catalogEntry({
    id: 'ext-sapa-pengguna', kind: 'extension', name: 'Sapa Pengguna', version: '1.0.0',
    description: 'Plugin sandbox yang mengirim notifikasi ke aplikasi RScode.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['notify'], refId: 'sapa-pengguna',
  }),
  catalogEntry({
    id: 'tema-samudra', kind: 'theme', name: 'Tema Samudra', version: '1.0.0',
    description: 'Aksen biru laut untuk tombol dan elemen aktif.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['apply-theme'], theme: { accent: '#0284c7' },
  }),
  catalogEntry({
    id: 'tema-senja', kind: 'theme', name: 'Tema Senja', version: '1.0.0',
    description: 'Aksen oranye senja untuk tombol dan elemen aktif.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['apply-theme'], theme: { accent: '#ea580c' },
  }),
  catalogEntry({
    id: 'tema-hutan', kind: 'theme', name: 'Tema Hutan', version: '1.0.0',
    description: 'Aksen hijau hutan untuk tombol dan elemen aktif.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['apply-theme'], theme: { accent: '#16a34a' },
  }),
  catalogEntry({
    id: 'tpl-web-kosong', kind: 'template', name: 'Template Web Kosong', version: '1.0.0',
    description: 'HTML + CSS + JS minimal siap edit dan preview.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['add-template-files'], refId: 'blank-web',
  }),
  catalogEntry({
    id: 'tpl-todo', kind: 'template', name: 'Template Aplikasi Todo', version: '1.0.0',
    description: 'Todo list vanilla JS dengan localStorage.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['add-template-files'], refId: 'todo-app',
  }),
  catalogEntry({
    id: 'tpl-catatan', kind: 'template', name: 'Template Catatan Markdown', version: '1.0.0',
    description: 'Struktur catatan Markdown: inbox, jurnal, referensi.',
    author: 'RScode', minAppVersion: '0.1.0', permissions: ['add-template-files'], refId: 'markdown-notes',
  }),
];

export function searchMarketplace(
  catalog: MarketplaceEntry[],
  query: string,
  kind?: MarketplaceKind | 'all',
): MarketplaceEntry[] {
  const needle = query.trim().toLowerCase();
  return catalog.filter((entry) => {
    if (kind && kind !== 'all' && entry.kind !== kind) return false;
    if (!needle) return true;
    return `${entry.name} ${entry.description} ${entry.author} ${entry.id}`.toLowerCase().includes(needle);
  });
}

/** CSS variables for a theme entry (empty for non-themes/invalid accent). */
export function themeCssVariables(entry: MarketplaceEntry): Record<string, string> {
  if (entry.kind !== 'theme' || !entry.theme || !HEX_COLOR_RE.test(entry.theme.accent)) return {};
  return { '--rscode-accent': entry.theme.accent };
}

// Install state machine: (absent) -> installed-enabled <-> installed-disabled -> (absent)
export interface InstalledEntry {
  status: 'installed-enabled' | 'installed-disabled';
  version: string;
  installedAt: string;
}

export type MarketplaceState = Record<string, InstalledEntry>;

export function installEntry(
  state: MarketplaceState,
  entry: MarketplaceEntry,
  appVersion: string = APP_VERSION,
  now: Date = new Date(),
): EcoResult<MarketplaceState> {
  const validated = validateMarketplaceEntry(entry);
  if (!validated.ok) return validated;
  if (!isCompatible(entry.minAppVersion, appVersion)) {
    return fail(`"${entry.name}" butuh RScode >= ${entry.minAppVersion}; versi aplikasi ini ${appVersion}.`);
  }
  if (state[entry.id]) return fail(`"${entry.name}" sudah terpasang.`);
  return {
    ok: true,
    value: { ...state, [entry.id]: { status: 'installed-enabled', version: entry.version, installedAt: now.toISOString() } },
  };
}

export function setEntryEnabled(state: MarketplaceState, id: string, enabled: boolean): EcoResult<MarketplaceState> {
  const existing = state[id];
  if (!existing) return fail(`Entri tidak terpasang: ${id}`);
  const nextStatus = enabled ? 'installed-enabled' : 'installed-disabled';
  if (existing.status === nextStatus) return fail(`Entri ${id} sudah ${enabled ? 'aktif' : 'nonaktif'}.`);
  return { ok: true, value: { ...state, [id]: { ...existing, status: nextStatus } } };
}

export function removeEntry(state: MarketplaceState, id: string): EcoResult<MarketplaceState> {
  if (!state[id]) return fail(`Entri tidak terpasang: ${id}`);
  const next = { ...state };
  delete next[id];
  return { ok: true, value: next };
}

export const MARKETPLACE_KEY = 'rscode.marketplace.v1';

export function isValidMarketplaceState(value: unknown): value is MarketplaceState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!ENTRY_ID_RE.test(id) || !entry || typeof entry !== 'object') return false;
    const installed = entry as Partial<InstalledEntry>;
    if (installed.status !== 'installed-enabled' && installed.status !== 'installed-disabled') return false;
    if (typeof installed.version !== 'string' || !parseSemver(installed.version)) return false;
    if (typeof installed.installedAt !== 'string') return false;
  }
  return true;
}

export function loadMarketplaceState(storage: { getItem(key: string): string | null } | null | undefined): MarketplaceState {
  if (!storage) return {};
  try {
    const raw = storage.getItem(MARKETPLACE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return isValidMarketplaceState(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Review comments (stored in the project, anchored to file + line)
// ---------------------------------------------------------------------------

export interface ReviewComment {
  id: string;
  path: string;
  line: number;
  author: string;
  body: string;
  createdAt: string;
  resolved: boolean;
}

export function addComment(
  comments: ReviewComment[],
  input: { path: string; line: number; author: string; body: string },
  now: Date = new Date(),
): EcoResult<ReviewComment[]> {
  const path = normalizePath(input.path);
  if (!path) return fail(`Path komentar tidak valid: ${input.path}`);
  if (!Number.isSafeInteger(input.line) || input.line < 1 || input.line > 1_000_000) {
    return fail('Baris komentar harus bilangan bulat >= 1.');
  }
  const author = input.author.trim();
  const body = input.body.trim();
  if (!author || author.length > 80) return fail('Nama penulis komentar wajib diisi (maks 80 karakter).');
  if (!body || body.length > 2000) return fail('Isi komentar wajib diisi (maks 2000 karakter).');
  const createdAt = now.toISOString();
  const comment: ReviewComment = {
    id: hashText(`${path}:${input.line}:${author}:${createdAt}:${body}:${comments.length}`),
    path,
    line: input.line,
    author,
    body,
    createdAt,
    resolved: false,
  };
  return { ok: true, value: [...comments, comment] };
}

export function resolveComment(comments: ReviewComment[], id: string, resolved = true): EcoResult<ReviewComment[]> {
  if (!comments.some((comment) => comment.id === id)) return fail(`Komentar tidak ditemukan: ${id}`);
  return { ok: true, value: comments.map((c) => (c.id === id ? { ...c, resolved } : c)) };
}

export function deleteComment(comments: ReviewComment[], id: string): EcoResult<ReviewComment[]> {
  if (!comments.some((comment) => comment.id === id)) return fail(`Komentar tidak ditemukan: ${id}`);
  return { ok: true, value: comments.filter((comment) => comment.id !== id) };
}

export function isValidReviewComments(value: unknown): value is ReviewComment[] {
  if (!Array.isArray(value) || value.length > 5000) return false;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return false;
    const comment = entry as Partial<ReviewComment>;
    if (typeof comment.id !== 'string' || !comment.id) return false;
    if (typeof comment.path !== 'string' || normalizePath(comment.path) !== comment.path) return false;
    if (!Number.isSafeInteger(comment.line) || (comment.line as number) < 1) return false;
    if (typeof comment.author !== 'string' || typeof comment.body !== 'string') return false;
    if (typeof comment.createdAt !== 'string' || typeof comment.resolved !== 'boolean') return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Project share bundle (export/import with per-file conflict choices)
// ---------------------------------------------------------------------------

export const SHARE_KIND = 'rscode-share-bundle';
export const SHARE_SCHEMA_VERSION = 1;

export interface ShareBundle {
  kind: typeof SHARE_KIND;
  schemaVersion: typeof SHARE_SCHEMA_VERSION;
  author: string;
  exportedAt: string;
  project: ProjectState;
  comments: ReviewComment[];
  checksum: string;
}

function canonicalSharePayload(bundle: Omit<ShareBundle, 'checksum'>): string {
  return JSON.stringify({
    kind: bundle.kind,
    schemaVersion: bundle.schemaVersion,
    author: bundle.author,
    exportedAt: bundle.exportedAt,
    project: bundle.project,
    comments: bundle.comments,
  });
}

export function createShareBundle(input: {
  project: ProjectState;
  comments: ReviewComment[];
  author: string;
  now?: Date;
}): EcoResult<ShareBundle> {
  const author = input.author.trim();
  if (!author || author.length > 80) return fail('Nama penulis bundle wajib diisi (maks 80 karakter).');
  if (!isValidProjectState(input.project)) return fail('Proyek tidak valid untuk dibagikan.');
  if (!isValidReviewComments(input.comments)) return fail('Komentar tidak valid untuk dibagikan.');
  const payload: Omit<ShareBundle, 'checksum'> = {
    kind: SHARE_KIND,
    schemaVersion: SHARE_SCHEMA_VERSION,
    author,
    exportedAt: (input.now ?? new Date()).toISOString(),
    project: { name: input.project.name, files: { ...input.project.files }, folders: [...input.project.folders] },
    comments: input.comments.map((comment) => ({ ...comment })),
  };
  return { ok: true, value: { ...payload, checksum: hashText(canonicalSharePayload(payload)) } };
}

export function parseShareBundle(input: string | unknown): EcoResult<ShareBundle> {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch (caught) {
      return fail(`Bundle bukan JSON valid: ${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail('Bundle harus berupa objek JSON.');
  const candidate = parsed as Partial<ShareBundle>;
  if (candidate.kind !== SHARE_KIND) return fail(`Bukan bundle berbagi RScode (kind: ${String(candidate.kind)}).`);
  if (candidate.schemaVersion !== SHARE_SCHEMA_VERSION) {
    return fail(`Versi skema bundle tidak didukung: ${String(candidate.schemaVersion)}.`);
  }
  if (typeof candidate.author !== 'string' || !candidate.author.trim()) return fail('Bundle tidak punya author.');
  if (typeof candidate.exportedAt !== 'string' || Number.isNaN(Date.parse(candidate.exportedAt))) {
    return fail('Bundle tidak punya exportedAt yang valid.');
  }
  if (!isValidProjectState(candidate.project)) return fail('Proyek di dalam bundle tidak valid.');
  if (!isValidReviewComments(candidate.comments)) return fail('Komentar di dalam bundle tidak valid.');
  if (typeof candidate.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(candidate.checksum)) {
    return fail('Checksum bundle hilang/format salah.');
  }
  const bundle = candidate as ShareBundle;
  if (hashText(canonicalSharePayload(bundle)) !== bundle.checksum) {
    return fail('Checksum bundle tidak cocok: file rusak atau diubah setelah diekspor. Impor dibatalkan.');
  }
  return { ok: true, value: bundle };
}

export interface ShareConflictReport {
  /** Same path, different content — needs a keep-mine/keep-theirs choice. */
  conflicts: string[];
  /** Only in the incoming bundle — will be added. */
  added: string[];
  /** Same path, same content. */
  identical: string[];
  /** Only in the current project — kept as-is. */
  onlyMine: string[];
}

export function detectShareConflicts(
  currentFiles: Record<string, string>,
  incomingFiles: Record<string, string>,
): ShareConflictReport {
  const conflicts: string[] = [];
  const added: string[] = [];
  const identical: string[] = [];
  const onlyMine: string[] = [];
  for (const path of Object.keys(incomingFiles).sort()) {
    if (!Object.prototype.hasOwnProperty.call(currentFiles, path)) added.push(path);
    else if (currentFiles[path] === incomingFiles[path]) identical.push(path);
    else conflicts.push(path);
  }
  for (const path of Object.keys(currentFiles).sort()) {
    if (!Object.prototype.hasOwnProperty.call(incomingFiles, path)) onlyMine.push(path);
  }
  return { conflicts, added, identical, onlyMine };
}

/**
 * Merge an imported bundle into current files. Every conflict must have an
 * explicit 'mine' | 'theirs' choice; unresolved conflicts abort the merge.
 */
export function applyShareImport(
  currentFiles: Record<string, string>,
  bundle: ShareBundle,
  choices: Record<string, 'mine' | 'theirs'>,
): EcoResult<{ files: Record<string, string>; report: ShareConflictReport }> {
  const report = detectShareConflicts(currentFiles, bundle.project.files);
  const unresolved = report.conflicts.filter((path) => choices[path] !== 'mine' && choices[path] !== 'theirs');
  if (unresolved.length) {
    return fail(`Konflik belum dipilih (punyaku/punya mereka): ${unresolved.join(', ')}`);
  }
  const files = { ...currentFiles };
  for (const path of report.added) files[path] = bundle.project.files[path] ?? '';
  for (const path of report.conflicts) {
    if (choices[path] === 'theirs') files[path] = bundle.project.files[path] ?? '';
  }
  return { ok: true, value: { files, report } };
}

// ---------------------------------------------------------------------------
// Sync protocol types + local simulation (pure reducer, vector-clock-ish)
// ---------------------------------------------------------------------------

export type VectorClock = Record<string, number>;

export type SyncMessage =
  | {
      type: 'file-upsert';
      actorId: string;
      path: string;
      content: string;
      /** Per-file version vector after this edit. */
      version: VectorClock;
    }
  | {
      type: 'file-delete';
      actorId: string;
      path: string;
      version: VectorClock;
    }
  | {
      type: 'comment-add';
      actorId: string;
      comment: ReviewComment;
      version: VectorClock;
    };

export interface CollabState {
  files: Record<string, string>;
  comments: ReviewComment[];
  /** path -> version vector of the last applied edit for that file. */
  fileVersions: Record<string, VectorClock>;
  /** actorId -> highest counter seen from that actor. */
  clock: VectorClock;
}

export function createCollabState(files: Record<string, string> = {}): CollabState {
  return { files: { ...files }, comments: [], fileVersions: {}, clock: {} };
}

function cloneCollab(state: CollabState): CollabState {
  return {
    files: { ...state.files },
    comments: state.comments.map((comment) => ({ ...comment })),
    fileVersions: Object.fromEntries(Object.entries(state.fileVersions).map(([k, v]) => [k, { ...v }])),
    clock: { ...state.clock },
  };
}

/** 'dominates' = a >= b everywhere and > somewhere; 'concurrent' = neither. */
export function compareVectorClocks(a: VectorClock, b: VectorClock): 'equal' | 'dominates' | 'dominated' | 'concurrent' {
  const actors = new Set([...Object.keys(a), ...Object.keys(b)]);
  let aGreater = false;
  let bGreater = false;
  for (const actor of actors) {
    const av = a[actor] ?? 0;
    const bv = b[actor] ?? 0;
    if (av > bv) aGreater = true;
    if (bv > av) bGreater = true;
  }
  if (aGreater && bGreater) return 'concurrent';
  if (aGreater) return 'dominates';
  if (bGreater) return 'dominated';
  return 'equal';
}

function nextVersion(state: CollabState, actorId: string, path: string): VectorClock {
  const current = state.fileVersions[path] ?? {};
  return { ...current, [actorId]: (current[actorId] ?? 0) + 1 };
}

/** Create + locally apply an edit message from this actor. */
export function makeLocalEdit(
  state: CollabState,
  actorId: string,
  path: string,
  content: string | null,
): EcoResult<{ state: CollabState; message: SyncMessage }> {
  if (!actorId.trim()) return fail('actorId tidak boleh kosong.');
  const normalized = normalizePath(path);
  if (!normalized) return fail(`Path tidak valid: ${path}`);
  const version = nextVersion(state, actorId, normalized);
  const message: SyncMessage = content === null
    ? { type: 'file-delete', actorId, path: normalized, version }
    : { type: 'file-upsert', actorId, path: normalized, content, version };
  const applied = applySyncMessage(state, message);
  if (!applied.ok) return applied;
  return { ok: true, value: { state: applied.value.state, message } };
}

export interface SyncApplyOutcome {
  state: CollabState;
  applied: boolean;
  /** Set when a concurrent edit to the same path was refused (kept local). */
  conflictPath?: string;
  note: string;
}

/**
 * Pure reducer for one sync message. Newer (dominating) versions apply,
 * stale/duplicate versions are ignored, concurrent edits to the same path
 * with different content are reported as conflicts and local content is
 * kept — never silently overwritten. This simulates the protocol locally;
 * transport/presence/auth need the server in docs/COLLABORATION-CONTRACT.md.
 */
export function applySyncMessage(state: CollabState, message: SyncMessage): EcoResult<SyncApplyOutcome> {
  if (!message || typeof message !== 'object' || typeof message.actorId !== 'string' || !message.actorId.trim()) {
    return fail('Pesan sinkronisasi tidak valid: actorId hilang.');
  }
  const next = cloneCollab(state);
  const mergeClock = (version: VectorClock) => {
    for (const [actor, counter] of Object.entries(version)) {
      if (typeof counter === 'number' && counter > (next.clock[actor] ?? 0)) next.clock[actor] = counter;
    }
  };

  if (message.type === 'comment-add') {
    if (!isValidReviewComments([message.comment])) return fail('Komentar pada pesan sinkronisasi tidak valid.');
    if (next.comments.some((comment) => comment.id === message.comment.id)) {
      return { ok: true, value: { state: next, applied: false, note: 'Komentar duplikat diabaikan.' } };
    }
    next.comments.push({ ...message.comment });
    mergeClock(message.version);
    return { ok: true, value: { state: next, applied: true, note: `Komentar dari ${message.actorId} ditambahkan.` } };
  }

  const path = normalizePath(message.path);
  if (!path) return fail(`Path pada pesan sinkronisasi tidak valid: ${message.path}`);
  const currentVersion = next.fileVersions[path] ?? {};
  const comparison = compareVectorClocks(message.version, currentVersion);
  if (comparison === 'dominated' || comparison === 'equal') {
    return { ok: true, value: { state: next, applied: false, note: `Pesan lama/duplikat untuk ${path} diabaikan.` } };
  }
  if (comparison === 'concurrent') {
    const incoming = message.type === 'file-upsert' ? message.content : undefined;
    if (incoming !== undefined && next.files[path] === incoming) {
      next.fileVersions[path] = { ...currentVersion, ...message.version };
      mergeClock(message.version);
      return { ok: true, value: { state: next, applied: false, note: `Edit bersamaan ${path} isinya sama; versi digabung.` } };
    }
    return {
      ok: true,
      value: {
        state: next,
        applied: false,
        conflictPath: path,
        note: `Konflik edit bersamaan pada ${path} dari ${message.actorId}; isi lokal dipertahankan, perlu pilihan manual.`,
      },
    };
  }
  // dominates: apply
  if (message.type === 'file-upsert') next.files[path] = message.content;
  else delete next.files[path];
  next.fileVersions[path] = { ...message.version };
  mergeClock(message.version);
  return { ok: true, value: { state: next, applied: true, note: `${path} diperbarui dari ${message.actorId}.` } };
}

// ---------------------------------------------------------------------------
// Privacy policy URL (Play requirement; configurable, empty = warning)
// ---------------------------------------------------------------------------

export type PrivacyUrlStatus =
  | { status: 'empty'; warning: string }
  | { status: 'valid'; url: string }
  | { status: 'invalid'; warning: string };

export function checkPrivacyPolicyUrl(value: string): PrivacyUrlStatus {
  const trimmed = value.trim();
  if (!trimmed) {
    return {
      status: 'empty',
      warning: 'URL privacy policy belum diisi. Google Play mewajibkan URL https publik yang tertaut di listing dan di dalam aplikasi sebelum rilis.',
    };
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { status: 'invalid', warning: 'URL privacy policy tidak valid.' };
  }
  if (url.protocol !== 'https:') return { status: 'invalid', warning: 'URL privacy policy harus https.' };
  if (url.username || url.password) return { status: 'invalid', warning: 'URL privacy policy tidak boleh berisi kredensial.' };
  return { status: 'valid', url: url.toString() };
}
