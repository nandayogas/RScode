/**
 * Cloud client logic (Phase 5 increment).
 *
 * Honest scope: this is the *client side* that can run on the phone today —
 * GitHub REST reads for a public repo (workflow runs/artifacts), a local
 * workspace snapshot bundle, deployment config generation, and a cost
 * estimator. There is NO RScode server: hosted workspace, remote terminal,
 * remote build/emulator, accounts, and billing do not exist yet; the
 * contract for them is documented in docs/CLOUD-CONTRACT.md and marked
 * BELUM DITES. Nothing here fakes a server response.
 *
 * Token handling: an optional GitHub token may be passed per call for the
 * Authorization header (session-only, held by the caller in memory). It is
 * never persisted, never put in a URL, and is redacted from error messages.
 */
import { isValidProjectState, normalizePath, type ProjectState } from './fs';
import { hashText, isValidGitState, type GitState } from './git';
import { validateSettings, type Settings } from './settings';
import { TEMPLATES, type ProjectTemplate } from './templates';

export type CloudResult<T> = { ok: true; value: T } | { ok: false; error: string };

function fail<T>(error: string): CloudResult<T> {
  return { ok: false, error };
}

// ---------------------------------------------------------------------------
// GitHub repo reference parsing/validation
// ---------------------------------------------------------------------------

export interface GitHubRepoRef {
  owner: string;
  repo: string;
  branch: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;

export function validateBranchName(branch: string): string | null {
  const value = branch.trim();
  if (!value) return 'Nama branch tidak boleh kosong.';
  if (value.length > 255) return 'Nama branch terlalu panjang.';
  if (/[\s~^:?*[\\\u0000-\u001f]/.test(value)) return `Nama branch mengandung karakter terlarang: ${branch}`;
  if (value.includes('..') || value.includes('//') || value.includes('@{')) return `Nama branch tidak valid: ${branch}`;
  if (value.startsWith('/') || value.endsWith('/') || value.startsWith('.') || value.endsWith('.')) {
    return `Nama branch tidak valid: ${branch}`;
  }
  if (value.endsWith('.lock') || value === '@' || value === 'HEAD') return `Nama branch tidak valid: ${branch}`;
  return null;
}

/**
 * Parse "owner/repo", "https://github.com/owner/repo(.git)", or
 * "git@github.com:owner/repo.git" plus an optional branch (default "main").
 */
export function parseGitHubRepo(input: string, branch = 'main'): CloudResult<GitHubRepoRef> {
  const raw = input.trim();
  if (!raw) return fail('Isi owner/repo GitHub dulu, contoh: nandayogas/RScode.');
  let path = raw;
  const httpsMatch = /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(raw);
  const sshMatch = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(raw);
  if (httpsMatch) path = `${httpsMatch[1]}/${httpsMatch[2]}`;
  else if (sshMatch) path = `${sshMatch[1]}/${sshMatch[2]}`;
  else if (/:\/\//.test(raw) || raw.includes('@')) {
    return fail('URL harus github.com, atau tulis langsung owner/repo.');
  }
  const parts = path.split('/');
  if (parts.length !== 2) return fail('Format harus owner/repo, contoh: nandayogas/RScode.');
  const owner = (parts[0] ?? '').trim();
  const repo = (parts[1] ?? '').trim().replace(/\.git$/i, '');
  if (!OWNER_RE.test(owner)) return fail(`Owner GitHub tidak valid: ${owner}`);
  if (!REPO_RE.test(repo) || repo === '.' || repo === '..') return fail(`Nama repo tidak valid: ${repo}`);
  const branchError = validateBranchName(branch);
  if (branchError) return fail(branchError);
  return { ok: true, value: { owner, repo, branch: branch.trim() } };
}

export interface GitHubUrls {
  apiRepo: string;
  apiContents: string;
  apiWorkflowRuns: string;
  apiArtifacts: string;
  repoPage: string;
  actionsPage: string;
  branchPage: string;
}

/** Build GitHub REST + web URLs. `contentsPath` is project-relative. */
export function buildGitHubUrls(ref: GitHubRepoRef, contentsPath = ''): CloudResult<GitHubUrls> {
  const owner = encodeURIComponent(ref.owner);
  const repo = encodeURIComponent(ref.repo);
  const branch = encodeURIComponent(ref.branch);
  let contentsSuffix = '';
  if (contentsPath.trim()) {
    const normalized = normalizePath(contentsPath);
    if (!normalized) return fail(`Path contents tidak valid: ${contentsPath}`);
    contentsSuffix = `/${normalized.split('/').map(encodeURIComponent).join('/')}`;
  }
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`;
  return {
    ok: true,
    value: {
      apiRepo: apiBase,
      apiContents: `${apiBase}/contents${contentsSuffix}?ref=${branch}`,
      apiWorkflowRuns: `${apiBase}/actions/runs?branch=${branch}&per_page=20`,
      apiArtifacts: `${apiBase}/actions/artifacts?per_page=20`,
      repoPage: `https://github.com/${owner}/${repo}`,
      actionsPage: `https://github.com/${owner}/${repo}/actions`,
      branchPage: `https://github.com/${owner}/${repo}/tree/${branch}`,
    },
  };
}

export function workflowRunArtifactsUrl(ref: GitHubRepoRef, runId: number): CloudResult<string> {
  if (!Number.isSafeInteger(runId) || runId <= 0) return fail(`ID run tidak valid: ${runId}`);
  return {
    ok: true,
    value: `https://api.github.com/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/actions/runs/${runId}/artifacts?per_page=20`,
  };
}

// ---------------------------------------------------------------------------
// GitHub Actions reads (injected fetch, public repo works without a token)
// ---------------------------------------------------------------------------

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<FetchResponseLike>;

function redact(text: string, token?: string): string {
  if (!token) return text;
  return text.split(token).join('[token disembunyikan]');
}

/** Headers for one request. Token is used only here, never stored/logged. */
export function githubHeaders(token?: string): CloudResult<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token !== undefined && token !== '') {
    if (/\s/.test(token)) return fail('Token mengandung spasi/baris baru; periksa kembali tokennya.');
    headers.Authorization = `Bearer ${token}`;
  }
  return { ok: true, value: headers };
}

export interface WorkflowRun {
  id: number;
  name: string;
  runNumber: number;
  status: string; // queued | in_progress | completed | ...
  conclusion: string | null; // success | failure | cancelled | null while running
  branch: string;
  event: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface WorkflowArtifact {
  id: number;
  name: string;
  sizeBytes: number;
  expired: boolean;
  createdAt: string;
  expiresAt: string;
  /** API download URL (needs auth); prefer the run page for manual download. */
  archiveDownloadUrl: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function parseRun(value: unknown): WorkflowRun | null {
  const run = asRecord(value);
  if (!run || typeof run.id !== 'number') return null;
  return {
    id: run.id,
    name: typeof run.name === 'string' ? run.name : '(tanpa nama)',
    runNumber: typeof run.run_number === 'number' ? run.run_number : 0,
    status: typeof run.status === 'string' ? run.status : 'unknown',
    conclusion: typeof run.conclusion === 'string' ? run.conclusion : null,
    branch: typeof run.head_branch === 'string' ? run.head_branch : '',
    event: typeof run.event === 'string' ? run.event : '',
    createdAt: typeof run.created_at === 'string' ? run.created_at : '',
    updatedAt: typeof run.updated_at === 'string' ? run.updated_at : '',
    htmlUrl: typeof run.html_url === 'string' ? run.html_url : '',
  };
}

function parseArtifact(value: unknown): WorkflowArtifact | null {
  const artifact = asRecord(value);
  if (!artifact || typeof artifact.id !== 'number' || typeof artifact.name !== 'string') return null;
  return {
    id: artifact.id,
    name: artifact.name,
    sizeBytes: typeof artifact.size_in_bytes === 'number' ? artifact.size_in_bytes : 0,
    expired: artifact.expired === true,
    createdAt: typeof artifact.created_at === 'string' ? artifact.created_at : '',
    expiresAt: typeof artifact.expires_at === 'string' ? artifact.expires_at : '',
    archiveDownloadUrl: typeof artifact.archive_download_url === 'string' ? artifact.archive_download_url : '',
  };
}

async function githubGet(fetchFn: FetchLike, url: string, token?: string): Promise<CloudResult<unknown>> {
  const headers = githubHeaders(token);
  if (!headers.ok) return headers;
  let response: FetchResponseLike;
  try {
    response = await fetchFn(url, { headers: headers.value });
  } catch (caught) {
    return fail(redact(`Gagal menghubungi GitHub: ${caught instanceof Error ? caught.message : String(caught)}`, token));
  }
  if (!response.ok) {
    const hint = response.status === 404
      ? 'Repo/run tidak ditemukan, atau repo privat tanpa token yang berhak.'
      : response.status === 401 || response.status === 403
        ? 'GitHub menolak (token salah/kurang izin, atau rate limit tercapai).'
        : 'Coba lagi nanti.';
    return fail(`GitHub API HTTP ${response.status}. ${hint}`);
  }
  try {
    return { ok: true, value: await response.json() };
  } catch {
    return fail('Respons GitHub bukan JSON yang valid.');
  }
}

/** List workflow runs. Public repos need no token; token is session-only. */
export async function listWorkflowRuns(
  fetchFn: FetchLike,
  ref: GitHubRepoRef,
  token?: string,
): Promise<CloudResult<WorkflowRun[]>> {
  const urls = buildGitHubUrls(ref);
  if (!urls.ok) return urls;
  const data = await githubGet(fetchFn, urls.value.apiWorkflowRuns, token);
  if (!data.ok) return data;
  const record = asRecord(data.value);
  const runs = record && Array.isArray(record.workflow_runs) ? record.workflow_runs : null;
  if (!runs) return fail('Format respons workflow runs tidak dikenal.');
  return { ok: true, value: runs.map(parseRun).filter((run): run is WorkflowRun => run !== null) };
}

export async function listRunArtifacts(
  fetchFn: FetchLike,
  ref: GitHubRepoRef,
  runId: number,
  token?: string,
): Promise<CloudResult<WorkflowArtifact[]>> {
  const url = workflowRunArtifactsUrl(ref, runId);
  if (!url.ok) return url;
  const data = await githubGet(fetchFn, url.value, token);
  if (!data.ok) return data;
  const record = asRecord(data.value);
  const artifacts = record && Array.isArray(record.artifacts) ? record.artifacts : null;
  if (!artifacts) return fail('Format respons artifacts tidak dikenal.');
  return { ok: true, value: artifacts.map(parseArtifact).filter((a): a is WorkflowArtifact => a !== null) };
}

export interface RunSummary {
  total: number;
  running: number;
  succeeded: number;
  failed: number;
  other: number;
  /** 0..1 over completed runs, null when nothing completed yet. */
  successRate: number | null;
  latest: WorkflowRun | null;
  label: string;
}

export function summarizeRuns(runs: WorkflowRun[]): RunSummary {
  const running = runs.filter((run) => run.status !== 'completed').length;
  const succeeded = runs.filter((run) => run.conclusion === 'success').length;
  const failed = runs.filter((run) => run.conclusion === 'failure').length;
  const completed = runs.filter((run) => run.status === 'completed').length;
  const latest = runs[0] ?? null;
  const label = !latest
    ? 'Belum ada workflow run.'
    : latest.status !== 'completed'
      ? `Run terakhir (${latest.name} #${latest.runNumber}) masih ${latest.status}.`
      : `Run terakhir (${latest.name} #${latest.runNumber}): ${latest.conclusion ?? 'selesai'}.`;
  return {
    total: runs.length,
    running,
    succeeded,
    failed,
    other: completed - succeeded - failed,
    successRate: completed ? succeeded / completed : null,
    latest,
    label,
  };
}

/** Latest run that looks like the Android debug APK build, else latest run. */
export function pickLatestAndroidRun(runs: WorkflowRun[]): WorkflowRun | null {
  const android = runs.find((run) => /android|apk|aab/i.test(run.name));
  return android ?? runs[0] ?? null;
}

export interface ArtifactGuidance {
  runPageUrl: string;
  artifacts: Array<{ name: string; expired: boolean; sizeBytes: number; expiresAt: string }>;
  steps: string[];
}

export function artifactDownloadGuidance(
  ref: GitHubRepoRef,
  run: WorkflowRun | null,
  artifacts: WorkflowArtifact[],
): ArtifactGuidance {
  const urls = buildGitHubUrls(ref);
  const actionsPage = urls.ok ? urls.value.actionsPage : `https://github.com/${ref.owner}/${ref.repo}/actions`;
  const runPageUrl = run?.htmlUrl || actionsPage;
  const steps = !run
    ? ['Belum ada run. Jalankan workflow Android debug APK dari tab Actions di GitHub, lalu refresh panel ini.']
    : run.status !== 'completed'
      ? [`Run #${run.runNumber} masih ${run.status}. Tunggu selesai, lalu refresh.`]
      : run.conclusion !== 'success'
        ? [`Run #${run.runNumber} selesai dengan kesimpulan ${run.conclusion ?? 'tidak diketahui'}. Buka halaman run untuk log error sebelum mengunduh artifact.`]
        : [
            'Buka halaman run di GitHub (tautan di panel ini) dan masuk dengan akun GitHub bila diminta.',
            'Di bagian Artifacts, unduh artifact APK (biasanya rscode-debug-apk) sebagai zip.',
            'Ekstrak zip, lalu instal file .apk di Android (izinkan instal dari browser/file manager bila diminta).',
            'Artifact kedaluwarsa mengikuti retensi GitHub; unduh sebelum tanggal kedaluwarsa yang tertera.',
          ];
  return {
    runPageUrl,
    artifacts: artifacts.map((a) => ({ name: a.name, expired: a.expired, sizeBytes: a.sizeBytes, expiresAt: a.expiresAt })),
    steps,
  };
}

// ---------------------------------------------------------------------------
// Workspace snapshot backup (export/import bundle with checksum + preview)
// ---------------------------------------------------------------------------

export const SNAPSHOT_KIND = 'rscode-workspace-snapshot';
export const SNAPSHOT_SCHEMA_VERSION = 1;

export interface WorkspaceSnapshot {
  kind: typeof SNAPSHOT_KIND;
  schemaVersion: typeof SNAPSHOT_SCHEMA_VERSION;
  createdAt: string;
  project: ProjectState;
  settings: Settings;
  git: GitState | null;
  /** Bundled templates at export time (id/name/description/files). */
  templates: ProjectTemplate[];
  /** FNV-1a hash of the canonical payload without this field. Not crypto. */
  checksum: string;
}

function canonicalSnapshotPayload(snapshot: Omit<WorkspaceSnapshot, 'checksum'>): string {
  return JSON.stringify({
    kind: snapshot.kind,
    schemaVersion: snapshot.schemaVersion,
    createdAt: snapshot.createdAt,
    project: snapshot.project,
    settings: snapshot.settings,
    git: snapshot.git,
    templates: snapshot.templates,
  });
}

export function createWorkspaceSnapshot(input: {
  project: ProjectState;
  settings: Settings;
  git: GitState | null;
  templates?: ProjectTemplate[];
  now?: Date;
}): WorkspaceSnapshot {
  const payload: Omit<WorkspaceSnapshot, 'checksum'> = {
    kind: SNAPSHOT_KIND,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    createdAt: (input.now ?? new Date()).toISOString(),
    project: { name: input.project.name, files: { ...input.project.files }, folders: [...input.project.folders] },
    settings: validateSettings(input.settings),
    git: input.git ? (JSON.parse(JSON.stringify(input.git)) as GitState) : null,
    templates: (input.templates ?? TEMPLATES).map((t) => ({ ...t, files: { ...t.files } })),
  };
  return { ...payload, checksum: hashText(canonicalSnapshotPayload(payload)) };
}

function isValidTemplateList(value: unknown): value is ProjectTemplate[] {
  if (!Array.isArray(value) || value.length > 100) return false;
  for (const entry of value) {
    const template = asRecord(entry);
    if (!template || typeof template.id !== 'string' || typeof template.name !== 'string') return false;
    if (typeof template.description !== 'string') return false;
    const files = asRecord(template.files);
    if (!files) return false;
    for (const [path, content] of Object.entries(files)) {
      if (normalizePath(path) !== path || typeof content !== 'string') return false;
    }
  }
  return true;
}

/** Parse + validate a snapshot bundle. Checksum mismatch = rejected. */
export function parseWorkspaceSnapshot(input: string | unknown): CloudResult<WorkspaceSnapshot> {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch (caught) {
      return fail(`Snapshot bukan JSON valid: ${caught instanceof Error ? caught.message : String(caught)}`);
    }
  }
  const candidate = asRecord(parsed);
  if (!candidate) return fail('Snapshot harus berupa objek JSON.');
  if (candidate.kind !== SNAPSHOT_KIND) return fail(`Bukan snapshot workspace RScode (kind: ${String(candidate.kind)}).`);
  if (candidate.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    return fail(`Versi skema snapshot tidak didukung: ${String(candidate.schemaVersion)} (didukung: ${SNAPSHOT_SCHEMA_VERSION}).`);
  }
  if (typeof candidate.createdAt !== 'string' || Number.isNaN(Date.parse(candidate.createdAt))) {
    return fail('Snapshot tidak punya createdAt yang valid.');
  }
  if (!isValidProjectState(candidate.project)) return fail('Proyek di dalam snapshot tidak valid.');
  if (candidate.git !== null && !isValidGitState(candidate.git)) return fail('State Git di dalam snapshot tidak valid.');
  if (!isValidTemplateList(candidate.templates)) return fail('Daftar template di dalam snapshot tidak valid.');
  if (typeof candidate.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(candidate.checksum)) {
    return fail('Checksum snapshot hilang/format salah.');
  }
  const snapshot: WorkspaceSnapshot = {
    kind: SNAPSHOT_KIND,
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    createdAt: candidate.createdAt,
    project: candidate.project,
    settings: validateSettings(candidate.settings),
    git: candidate.git as GitState | null,
    templates: candidate.templates,
    checksum: candidate.checksum,
  };
  const expected = hashText(canonicalSnapshotPayload(snapshot));
  if (expected !== snapshot.checksum) {
    return fail('Checksum snapshot tidak cocok: file rusak atau diubah setelah diekspor. Restore dibatalkan.');
  }
  return { ok: true, value: snapshot };
}

export interface SnapshotRestorePreview {
  projectNameChanged: boolean;
  filesAdded: string[];
  filesRemoved: string[];
  filesChanged: string[];
  filesUnchanged: number;
  settingsChanged: boolean;
  gitChanged: boolean;
  templateIds: string[];
  summary: string;
}

/** Conflict/diff preview shown BEFORE any restore is applied. */
export function previewSnapshotRestore(
  current: { project: ProjectState; settings: Settings; git: GitState | null },
  snapshot: WorkspaceSnapshot,
): SnapshotRestorePreview {
  const currentPaths = new Set(Object.keys(current.project.files));
  const snapshotPaths = new Set(Object.keys(snapshot.project.files));
  const filesAdded = [...snapshotPaths].filter((p) => !currentPaths.has(p)).sort();
  const filesRemoved = [...currentPaths].filter((p) => !snapshotPaths.has(p)).sort();
  const filesChanged = [...snapshotPaths]
    .filter((p) => currentPaths.has(p) && current.project.files[p] !== snapshot.project.files[p])
    .sort();
  const filesUnchanged = [...snapshotPaths].filter(
    (p) => currentPaths.has(p) && current.project.files[p] === snapshot.project.files[p],
  ).length;
  const settingsChanged = JSON.stringify(validateSettings(current.settings)) !== JSON.stringify(snapshot.settings);
  const gitChanged = JSON.stringify(current.git) !== JSON.stringify(snapshot.git);
  const summary = `Restore "${snapshot.project.name}" (${new Date(snapshot.createdAt).toLocaleString('id-ID')}): `
    + `${filesAdded.length} file baru, ${filesChanged.length} file ditimpa, ${filesRemoved.length} file hilang, `
    + `${filesUnchanged} file sama${settingsChanged ? ', pengaturan berubah' : ''}${gitChanged ? ', state Git berubah' : ''}.`;
  return {
    projectNameChanged: current.project.name !== snapshot.project.name,
    filesAdded,
    filesRemoved,
    filesChanged,
    filesUnchanged,
    settingsChanged,
    gitChanged,
    templateIds: snapshot.templates.map((t) => t.id),
    summary,
  };
}

// ---------------------------------------------------------------------------
// Deployment config generation
// ---------------------------------------------------------------------------

export interface DeploymentInput {
  projectName: string;
  owner: string;
  repo: string;
  branch?: string;
  /** Folder published as the static site root, e.g. "." or "dist". */
  publishDir?: string;
}

function yamlSafe(value: string): string {
  return value.replace(/[\r\n]/g, ' ').trim();
}

/**
 * Generate deployment config files for the user's own project. The GitHub
 * Pages workflow is written under deploy/ with copy instructions — RScode
 * does not silently write into .github/workflows of the user's repo.
 */
export function generateDeploymentConfigs(input: DeploymentInput): CloudResult<Record<string, string>> {
  const ref = parseGitHubRepo(`${input.owner}/${input.repo}`, input.branch ?? 'main');
  if (!ref.ok) return ref;
  const name = yamlSafe(input.projectName) || ref.value.repo;
  const publishDir = (input.publishDir ?? '.').trim() || '.';
  if (publishDir !== '.' && normalizePath(publishDir) !== publishDir) {
    return fail(`Folder publish tidak valid: ${input.publishDir}`);
  }
  const pagesWorkflow = [
    `# GitHub Pages untuk ${name} — dihasilkan RScode (Phase 5).`,
    '# Salin file ini ke .github/workflows/deploy-pages.yml di repo kamu,',
    '# lalu aktifkan Settings > Pages > Source: GitHub Actions.',
    'name: Deploy GitHub Pages',
    'on:',
    '  push:',
    `    branches: [${ref.value.branch}]`,
    '  workflow_dispatch:',
    'permissions:',
    '  contents: read',
    '  pages: write',
    '  id-token: write',
    'concurrency:',
    '  group: pages',
    '  cancel-in-progress: false',
    'jobs:',
    '  deploy:',
    '    runs-on: ubuntu-latest',
    '    environment:',
    '      name: github-pages',
    '      url: ${{ steps.deployment.outputs.page_url }}',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - uses: actions/configure-pages@v5',
    '      - uses: actions/upload-pages-artifact@v3',
    '        with:',
    `          path: ${publishDir}`,
    '      - id: deployment',
    '        uses: actions/deploy-pages@v4',
    '',
  ].join('\n');
  const netlify = [
    `# Static hosting (Netlify) untuk ${name} — dihasilkan RScode.`,
    '[build]',
    `  publish = "${publishDir}"`,
    '',
    '[[headers]]',
    '  for = "/*"',
    '  [headers.values]',
    '    X-Content-Type-Options = "nosniff"',
    '    Referrer-Policy = "no-referrer"',
    '',
  ].join('\n');
  const vercel = `${JSON.stringify({
    $schema: 'https://openapi.vercel.sh/vercel.json',
    framework: null,
    outputDirectory: publishDir === '.' ? undefined : publishDir,
    headers: [{
      source: '/(.*)',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
    }],
  }, null, 2)}\n`;
  const checklist = [
    `# Checklist rilis Android — ${name}`,
    '',
    'Dihasilkan RScode (Phase 5). Detail lengkap dan syarat Google Play',
    'terbaru ada di `docs/PLAYSTORE-RELEASE.md` pada repo RScode.',
    '',
    '- [ ] Debug APK hijau di GitHub Actions + smoke test perangkat nyata.',
    '- [ ] AAB rilis dibangun (Play mewajibkan AAB, bukan APK).',
    '- [ ] Ditandatangani upload key milik sendiri; Play App Signing aktif.',
    '      Keystore/password tidak pernah masuk repo atau dibagikan.',
    '- [ ] versionCode naik dari upload sebelumnya (tidak pernah dipakai ulang).',
    '- [ ] Privacy policy terbit di URL https publik dan tertaut di aplikasi',
    '      (Pengaturan > Tentang) serta di Play Console.',
    '- [ ] Form Data safety konsisten dengan privacy policy.',
    '- [ ] Ikon 512x512, feature graphic, screenshot perangkat nyata.',
    '- [ ] Upload ke internal testing dulu sebelum production.',
    '',
    `Repo: https://github.com/${ref.value.owner}/${ref.value.repo} (branch ${ref.value.branch})`,
    '',
  ].join('\n');
  const readme = [
    `# Deployment — ${name}`,
    '',
    '- `github-pages.workflow.yml` — salin ke `.github/workflows/deploy-pages.yml`,',
    '  aktifkan Pages (Source: GitHub Actions). Situs: '
      + `https://${ref.value.owner}.github.io/${ref.value.repo}/`,
    '- `netlify.toml` / `vercel.json` — konfigurasi static hosting alternatif;',
    '  hubungkan repo ini di dashboard penyedia pilihanmu.',
    '- `ANDROID-RELEASE-CHECKLIST.md` — checklist rilis Android/Play.',
    '',
    'RScode hanya menghasilkan file konfigurasi ini. Deployment sungguhan',
    'berjalan di GitHub/penyedia hosting pilihanmu dan BELUM DITES dari sini.',
    '',
  ].join('\n');
  return {
    ok: true,
    value: {
      'deploy/github-pages.workflow.yml': pagesWorkflow,
      'deploy/netlify.toml': netlify,
      'deploy/vercel.json': vercel,
      'deploy/ANDROID-RELEASE-CHECKLIST.md': checklist,
      'deploy/README.md': readme,
    },
  };
}

// ---------------------------------------------------------------------------
// Cost / quota transparency (estimates only — never billing)
// ---------------------------------------------------------------------------

export interface CostInputs {
  actionsRunsPerMonth: number;
  minutesPerRun: number;
  /** Included Actions minutes per month on the user's plan (user-entered). */
  actionsIncludedMinutes: number;
  /** USD per extra Actions minute (user-entered from their plan). */
  actionsPricePerMinuteUsd: number;
  storageGb: number;
  storagePricePerGbMonthUsd: number;
  aiRequestsPerMonth: number;
  aiCostPerRequestUsd: number;
}

export const DEFAULT_COST_INPUTS: CostInputs = {
  actionsRunsPerMonth: 30,
  minutesPerRun: 10,
  actionsIncludedMinutes: 0,
  actionsPricePerMinuteUsd: 0,
  storageGb: 0.1,
  storagePricePerGbMonthUsd: 0,
  aiRequestsPerMonth: 100,
  aiCostPerRequestUsd: 0,
};

export interface CostLine {
  id: 'actions' | 'storage' | 'ai';
  label: string;
  detail: string;
  estimatedUsdPerMonth: number;
}

export interface CostEstimate {
  lines: CostLine[];
  totalUsdPerMonth: number;
  actionsMinutesPerMonth: number;
  actionsBillableMinutes: number;
  warnings: string[];
  /** Always shown in UI: these are user-input estimates, not an invoice. */
  disclaimer: string;
}

export const COST_DISCLAIMER = 'Estimasi dari angka yang kamu masukkan sendiri — bukan tagihan, bukan kuota resmi. '
  + 'Harga/kuota sebenarnya mengikuti plan GitHub dan provider AI pilihanmu; periksa dashboard mereka.';

function nonNegative(value: number, label: string): CloudResult<number> {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fail(`${label} harus angka >= 0.`);
  }
  return { ok: true, value };
}

export function estimateCosts(inputs: CostInputs): CloudResult<CostEstimate> {
  const fields: Array<[number, string]> = [
    [inputs.actionsRunsPerMonth, 'Run Actions per bulan'],
    [inputs.minutesPerRun, 'Menit per run'],
    [inputs.actionsIncludedMinutes, 'Menit Actions termasuk plan'],
    [inputs.actionsPricePerMinuteUsd, 'Harga per menit Actions'],
    [inputs.storageGb, 'Storage (GB)'],
    [inputs.storagePricePerGbMonthUsd, 'Harga storage per GB/bulan'],
    [inputs.aiRequestsPerMonth, 'Request AI per bulan'],
    [inputs.aiCostPerRequestUsd, 'Biaya AI per request'],
  ];
  for (const [value, label] of fields) {
    const checked = nonNegative(value, label);
    if (!checked.ok) return checked;
  }
  const actionsMinutes = inputs.actionsRunsPerMonth * inputs.minutesPerRun;
  const billable = Math.max(0, actionsMinutes - inputs.actionsIncludedMinutes);
  const lines: CostLine[] = [
    {
      id: 'actions',
      label: 'GitHub Actions',
      detail: `${inputs.actionsRunsPerMonth} run x ${inputs.minutesPerRun} menit = ${actionsMinutes} menit/bulan; `
        + `${inputs.actionsIncludedMinutes} menit termasuk plan, ${billable} menit berpotensi berbayar.`,
      estimatedUsdPerMonth: billable * inputs.actionsPricePerMinuteUsd,
    },
    {
      id: 'storage',
      label: 'Storage artifact/snapshot',
      detail: `${inputs.storageGb} GB x $${inputs.storagePricePerGbMonthUsd}/GB/bulan.`,
      estimatedUsdPerMonth: inputs.storageGb * inputs.storagePricePerGbMonthUsd,
    },
    {
      id: 'ai',
      label: 'Provider AI (key milikmu)',
      detail: `${inputs.aiRequestsPerMonth} request x $${inputs.aiCostPerRequestUsd}/request.`,
      estimatedUsdPerMonth: inputs.aiRequestsPerMonth * inputs.aiCostPerRequestUsd,
    },
  ];
  const warnings: string[] = [];
  if (billable > 0 && inputs.actionsPricePerMinuteUsd === 0) {
    warnings.push('Ada menit Actions di luar kuota termasuk, tapi harga per menit masih 0 — isi dari plan GitHub kamu agar estimasi berarti.');
  }
  if (inputs.aiRequestsPerMonth > 0 && inputs.aiCostPerRequestUsd === 0) {
    warnings.push('Biaya AI per request masih 0 — isi dari harga provider pilihanmu (atau 0 bila memang gratis).');
  }
  return {
    ok: true,
    value: {
      lines,
      totalUsdPerMonth: lines.reduce((sum, line) => sum + line.estimatedUsdPerMonth, 0),
      actionsMinutesPerMonth: actionsMinutes,
      actionsBillableMinutes: billable,
      warnings,
      disclaimer: COST_DISCLAIMER,
    },
  };
}
