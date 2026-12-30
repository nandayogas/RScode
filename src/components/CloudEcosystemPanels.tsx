import { useMemo, useRef, useState } from 'react';
import type { ProjectState } from '../lib/fs';
import type { GitState } from '../lib/git';
import type { Settings } from '../lib/settings';
import { DEFAULT_ACCENT_COLOR } from '../lib/settings';
import {
  DEFAULT_COST_INPUTS, artifactDownloadGuidance, createWorkspaceSnapshot, estimateCosts,
  generateDeploymentConfigs, listRunArtifacts, listWorkflowRuns, parseGitHubRepo,
  parseWorkspaceSnapshot, pickLatestAndroidRun, previewSnapshotRestore, summarizeRuns,
  type CostInputs, type FetchLike, type WorkflowArtifact, type WorkflowRun, type WorkspaceSnapshot,
} from '../lib/cloud';
import {
  MARKETPLACE_CATALOG, MARKETPLACE_KEY, addComment, applyShareImport, applySyncMessage,
  createCollabState, createShareBundle, deleteComment, detectShareConflicts, installEntry,
  isCompatible, isValidReviewComments, loadMarketplaceState, makeLocalEdit, parseShareBundle,
  removeEntry, resolveComment, searchMarketplace, setEntryEnabled,
  type MarketplaceEntry, type MarketplaceKind, type MarketplaceState, type ReviewComment, type ShareBundle,
} from '../lib/ecosystem';
import { LOCAL_CATALOG, PLUGINS_KEY, installPlugin, loadPluginStore, removePlugin, setPluginEnabled } from '../lib/plugins';
import { applyTemplateToProject } from '../lib/templates';

export interface CloudPanelProps {
  project: ProjectState;
  settings: Settings;
  git: GitState | null;
  onRestoreSnapshot: (snapshot: WorkspaceSnapshot) => void;
  onApplyFiles: (nextFiles: Record<string, string>, message: string) => void;
  notify: (message: string) => void;
}

const REPO_KEY = 'rscode.cloud.repo.v1';

function downloadJson(filename: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

const browserFetch: FetchLike = async (url, init) => {
  const response = await fetch(url, { headers: init?.headers });
  return { ok: response.ok, status: response.status, json: () => response.json() as Promise<unknown> };
};

export function CloudPanel({ project, settings, git, onRestoreSnapshot, onApplyFiles, notify }: CloudPanelProps) {
  const savedRepo = useMemo(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(REPO_KEY) ?? 'null');
      if (parsed && typeof parsed === 'object') {
        const record = parsed as Record<string, unknown>;
        return {
          repo: typeof record.repo === 'string' ? record.repo : '',
          branch: typeof record.branch === 'string' ? record.branch : 'main',
        };
      }
    } catch { /* abaikan */ }
    return { repo: '', branch: 'main' };
  }, []);
  const [repoInput, setRepoInput] = useState(savedRepo.repo);
  const [branch, setBranch] = useState(savedRepo.branch);
  // Token: state sesi saja, tidak pernah disimpan ke storage/log/URL.
  const [token, setToken] = useState('');
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [artifacts, setArtifacts] = useState<WorkflowArtifact[]>([]);
  const [cloudError, setCloudError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingSnapshot, setPendingSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const snapshotRef = useRef<HTMLInputElement | null>(null);
  const [publishDir, setPublishDir] = useState('.');
  const [deployPreview, setDeployPreview] = useState<Record<string, string> | null>(null);
  const [costs, setCosts] = useState<CostInputs>(DEFAULT_COST_INPUTS);

  const summary = summarizeRuns(runs);
  const androidRun = pickLatestAndroidRun(runs);
  const parsedRef = parseGitHubRepo(repoInput || 'owner/repo', branch);
  const guidance = parsedRef.ok && repoInput.trim()
    ? artifactDownloadGuidance(parsedRef.value, androidRun, artifacts)
    : null;
  const estimate = estimateCosts(costs);
  const restorePreview = pendingSnapshot
    ? previewSnapshotRestore({ project, settings, git }, pendingSnapshot)
    : null;

  async function refreshRuns() {
    const ref = parseGitHubRepo(repoInput, branch);
    if (!ref.ok) { setCloudError(ref.error); return; }
    setCloudError('');
    setLoading(true);
    try {
      localStorage.setItem(REPO_KEY, JSON.stringify({ repo: repoInput.trim(), branch: branch.trim() }));
    } catch { /* penyimpanan penuh: abaikan */ }
    const result = await listWorkflowRuns(browserFetch, ref.value, token || undefined);
    if (!result.ok) {
      setCloudError(result.error);
      setLoading(false);
      return;
    }
    setRuns(result.value);
    const latest = pickLatestAndroidRun(result.value);
    if (latest) {
      const artifactResult = await listRunArtifacts(browserFetch, ref.value, latest.id, token || undefined);
      if (artifactResult.ok) setArtifacts(artifactResult.value);
      else setCloudError(artifactResult.error);
    } else {
      setArtifacts([]);
    }
    setLoading(false);
    notify(`GitHub Actions: ${result.value.length} run dimuat untuk ${ref.value.owner}/${ref.value.repo}.`);
  }

  async function importSnapshot(file: File) {
    const parsed = parseWorkspaceSnapshot(await file.text());
    if (!parsed.ok) {
      setCloudError(parsed.error);
      setPendingSnapshot(null);
      return;
    }
    setCloudError('');
    setPendingSnapshot(parsed.value);
  }

  function generateDeploy() {
    const ref = parseGitHubRepo(repoInput, branch);
    if (!ref.ok) { setCloudError(ref.error); return; }
    const configs = generateDeploymentConfigs({
      projectName: project.name, owner: ref.value.owner, repo: ref.value.repo,
      branch: ref.value.branch, publishDir,
    });
    if (!configs.ok) { setCloudError(configs.error); return; }
    setCloudError('');
    setDeployPreview(configs.value);
  }

  function applyDeploy() {
    if (!deployPreview) return;
    const overwritten = Object.keys(deployPreview).filter((path) => project.files[path] !== undefined);
    const warning = overwritten.length ? `\nFile yang ditimpa: ${overwritten.join(', ')}` : '';
    if (!window.confirm(`Tulis ${Object.keys(deployPreview).length} file konfigurasi deployment ke proyek?${warning}`)) return;
    onApplyFiles({ ...project.files, ...deployPreview }, 'Konfigurasi deployment ditulis ke folder deploy/.');
  }

  const costFields: Array<[keyof CostInputs, string]> = [
    ['actionsRunsPerMonth', 'Run GitHub Actions / bulan'],
    ['minutesPerRun', 'Menit per run'],
    ['actionsIncludedMinutes', 'Menit Actions termasuk plan kamu'],
    ['actionsPricePerMinuteUsd', 'Harga USD / menit Actions ekstra (dari plan kamu)'],
    ['storageGb', 'Storage artifact/snapshot (GB)'],
    ['storagePricePerGbMonthUsd', 'Harga USD storage / GB / bulan'],
    ['aiRequestsPerMonth', 'Request AI / bulan'],
    ['aiCostPerRequestUsd', 'Biaya USD / request AI (provider pilihanmu)'],
  ];

  return (
    <section className="panel" aria-label="Cloud dan remote build">
      <h2>Cloud &amp; Remote Build (Phase 5)</h2>
      <p className="muted small">
        Klien GitHub untuk repo publik: status workflow run + artifact APK, snapshot backup,
        konfigurasi deployment, dan estimasi biaya. <strong>Tidak ada server RScode</strong> —
        workspace terhosting, remote terminal/build/emulator, akun, dan billing adalah kontrak
        di <code>docs/CLOUD-CONTRACT.md</code> dan <strong>BELUM DITES</strong>.
      </p>

      <h3>GitHub Actions — build Android</h3>
      <label>Repo GitHub (owner/repo atau URL)
        <input value={repoInput} onChange={(e) => setRepoInput(e.target.value)} placeholder="nandayogas/RScode" autoComplete="off" />
      </label>
      <label>Branch
        <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" autoComplete="off" />
      </label>
      <label>Token GitHub (opsional, hanya untuk repo privat)
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="kosong untuk repo publik" autoComplete="off" />
      </label>
      <p className="muted small">
        Token hanya dipakai sebagai header permintaan ini selama sesi panel terbuka;
        tidak disimpan, tidak masuk URL/log/ekspor. Hapus setelah selesai bila memakai perangkat bersama.
      </p>
      <div className="row wrap">
        <button type="button" onClick={() => void refreshRuns()} disabled={loading}>
          {loading ? 'Memuat…' : 'Refresh Status Build'}
        </button>
        {token && <button type="button" className="secondary" onClick={() => setToken('')}>Hapus Token dari Sesi</button>}
      </div>
      {cloudError && <p className="error" role="alert">{cloudError}</p>}
      {runs.length > 0 && (
        <>
          <p className="small">{summary.label}</p>
          <p className="muted small">
            {summary.total} run · {summary.succeeded} sukses · {summary.failed} gagal · {summary.running} berjalan
            {summary.successRate !== null && ` · tingkat sukses ${Math.round(summary.successRate * 100)}%`}
          </p>
          <ul className="result-list">
            {runs.slice(0, 10).map((run) => (
              <li key={run.id}>
                <span className={`git-state ${run.conclusion === 'success' ? 'git-added' : run.conclusion === 'failure' ? 'git-deleted' : 'git-modified'}`}>
                  {run.status === 'completed' ? run.conclusion ?? 'selesai' : run.status}
                </span>
                <span className="grow">
                  {run.name} #{run.runNumber}
                  <br /><small className="muted">{run.branch} · {run.event} · {run.createdAt ? new Date(run.createdAt).toLocaleString('id-ID') : ''}</small>
                </span>
                {run.htmlUrl && <a href={run.htmlUrl} target="_blank" rel="noreferrer">Buka</a>}
              </li>
            ))}
          </ul>
        </>
      )}
      {guidance && androidRun && (
        <>
          <h3>Artifact APK terakhir</h3>
          <p className="small">
            {androidRun.name} #{androidRun.runNumber}: {androidRun.status}
            {androidRun.conclusion ? ` / ${androidRun.conclusion}` : ''} —{' '}
            <a href={guidance.runPageUrl} target="_blank" rel="noreferrer">halaman run di GitHub</a>
          </p>
          {guidance.artifacts.length === 0 && <p className="muted small">Belum ada artifact pada run ini.</p>}
          <ul className="result-list">
            {guidance.artifacts.map((artifact) => (
              <li key={artifact.name}>
                <span className="grow">
                  {artifact.name} · {(artifact.sizeBytes / 1024 / 1024).toFixed(2)} MB
                  {artifact.expired ? ' · KEDALUWARSA' : artifact.expiresAt ? ` · kedaluwarsa ${new Date(artifact.expiresAt).toLocaleDateString('id-ID')}` : ''}
                </span>
              </li>
            ))}
          </ul>
          <ol className="small">
            {guidance.steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </>
      )}

      <h3>Snapshot backup workspace</h3>
      <p className="muted small">
        Bundle JSON berisi file proyek + pengaturan + state Git lokal + template, dengan
        versi skema dan checksum. Impor selalu menampilkan pratinjau konflik sebelum restore.
      </p>
      <div className="row wrap">
        <button type="button" onClick={() => {
          downloadJson(`${project.name || 'rscode'}.snapshot.json`, createWorkspaceSnapshot({ project, settings, git }));
          notify('Snapshot workspace diekspor.');
        }}>Ekspor Snapshot</button>
        <button type="button" className="secondary" onClick={() => snapshotRef.current?.click()}>Impor Snapshot…</button>
        <input ref={snapshotRef} type="file" accept="application/json,.json" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importSnapshot(file);
          event.target.value = '';
        }} />
      </div>
      {pendingSnapshot && restorePreview && (
        <div className="chat">
          <strong>Pratinjau restore — belum diterapkan</strong>
          <p className="small">{restorePreview.summary}</p>
          {restorePreview.filesChanged.length > 0 && <p className="small">Ditimp: {restorePreview.filesChanged.join(', ')}</p>}
          {restorePreview.filesRemoved.length > 0 && <p className="small">Hilang: {restorePreview.filesRemoved.join(', ')}</p>}
          {restorePreview.filesAdded.length > 0 && <p className="small">Baru: {restorePreview.filesAdded.join(', ')}</p>}
          <div className="row wrap">
            <button type="button" onClick={() => {
              if (window.confirm('Terapkan restore snapshot ini? Proyek, pengaturan, dan state Git saat ini akan diganti.')) {
                onRestoreSnapshot(pendingSnapshot);
                setPendingSnapshot(null);
              }
            }}>Terapkan Restore</button>
            <button type="button" className="secondary" onClick={() => setPendingSnapshot(null)}>Batal</button>
          </div>
        </div>
      )}

      <h3>Konfigurasi deployment</h3>
      <label>Folder publish situs statis
        <input value={publishDir} onChange={(e) => setPublishDir(e.target.value)} placeholder="." autoComplete="off" />
      </label>
      <div className="row wrap">
        <button type="button" className="secondary" onClick={generateDeploy}>Generate Konfigurasi</button>
        {deployPreview && <button type="button" onClick={applyDeploy}>Tulis ke Proyek (deploy/)</button>}
      </div>
      {deployPreview && (
        <ul className="result-list">
          {Object.keys(deployPreview).sort().map((path) => <li key={path}><span className="grow">{path}</span></li>)}
        </ul>
      )}
      <p className="muted small">
        Menghasilkan workflow GitHub Pages (salin manual ke <code>.github/workflows/</code>),
        konfigurasi Netlify/Vercel, dan checklist rilis Android yang menautkan
        <code> docs/PLAYSTORE-RELEASE.md</code>. Deployment sungguhan berjalan di penyedia pilihanmu — BELUM DITES dari sini.
      </p>

      <h3>Transparansi biaya &amp; kuota</h3>
      <div className="grid-2">
        {costFields.map(([key, label]) => (
          <label key={key}>{label}
            <input type="number" min={0} step="any" value={costs[key]}
              onChange={(e) => setCosts({ ...costs, [key]: Number(e.target.value) })} />
          </label>
        ))}
      </div>
      {estimate.ok ? (
        <>
          <ul className="result-list">
            {estimate.value.lines.map((line) => (
              <li key={line.id}>
                <span className="grow"><strong>{line.label}</strong><br /><small className="muted">{line.detail}</small></span>
                <strong>${line.estimatedUsdPerMonth.toFixed(2)}/bln</strong>
              </li>
            ))}
          </ul>
          <p className="small">Total estimasi: <strong>${estimate.value.totalUsdPerMonth.toFixed(2)}/bulan</strong></p>
          {estimate.value.warnings.map((warning) => <p key={warning} className="notice small">{warning}</p>)}
          <p className="muted small">{estimate.value.disclaimer}</p>
        </>
      ) : (
        <p className="error" role="alert">{estimate.error}</p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

export interface EcosystemPanelProps {
  project: ProjectState;
  activePath: string | null;
  settings: Settings;
  onApplyFiles: (nextFiles: Record<string, string>, message: string) => void;
  onUpdateSettings: (patch: Partial<Settings>) => void;
  onOpenFile: (path: string) => void;
  notify: (message: string) => void;
}

const COMMENTS_KEY = 'rscode.comments.v1';

function loadComments(projectName: string): ReviewComment[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COMMENTS_KEY) ?? 'null');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const list = (parsed as Record<string, unknown>)[projectName];
      if (isValidReviewComments(list)) return list;
    }
  } catch { /* abaikan */ }
  return [];
}

function saveComments(projectName: string, comments: ReviewComment[]) {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COMMENTS_KEY) ?? 'null');
    const record = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? { ...(parsed as Record<string, unknown>) }
      : {};
    record[projectName] = comments;
    localStorage.setItem(COMMENTS_KEY, JSON.stringify(record));
  } catch { /* penyimpanan penuh: komentar tetap tampil sesi ini */ }
}

export function EcosystemPanel({
  project, activePath, settings, onApplyFiles, onUpdateSettings, onOpenFile, notify,
}: EcosystemPanelProps) {
  const [marketState, setMarketState] = useState<MarketplaceState>(() => loadMarketplaceState(localStorage));
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<MarketplaceKind | 'all'>('all');
  const [error, setError] = useState('');
  const [author, setAuthor] = useState('');
  const [comments, setComments] = useState<ReviewComment[]>(() => loadComments(project.name));
  const [commentLine, setCommentLine] = useState(1);
  const [commentBody, setCommentBody] = useState('');
  const [pendingBundle, setPendingBundle] = useState<ShareBundle | null>(null);
  const [choices, setChoices] = useState<Record<string, 'mine' | 'theirs'>>({});
  const [simLog, setSimLog] = useState<string[]>([]);
  const bundleRef = useRef<HTMLInputElement | null>(null);

  const entries = searchMarketplace(MARKETPLACE_CATALOG, query, kind);
  const conflictReport = pendingBundle ? detectShareConflicts(project.files, pendingBundle.project.files) : null;

  function persistMarket(next: MarketplaceState) {
    setMarketState(next);
    try {
      localStorage.setItem(MARKETPLACE_KEY, JSON.stringify(next));
    } catch {
      setError('Gagal menyimpan state marketplace ke localStorage (penuh/tidak tersedia).');
    }
  }

  function syncPlugin(entry: MarketplaceEntry, action: 'install' | 'enable' | 'disable' | 'remove') {
    if (entry.kind !== 'extension' || !entry.refId) return;
    const store = loadPluginStore(localStorage);
    let result;
    if (action === 'install') {
      const plugin = LOCAL_CATALOG.find((candidate) => candidate.manifest.id === entry.refId);
      if (!plugin) return;
      result = installPlugin(store, plugin);
    } else if (action === 'remove') {
      result = removePlugin(store, entry.refId);
    } else {
      result = setPluginEnabled(store, entry.refId, action === 'enable');
    }
    if (result.ok) {
      try { localStorage.setItem(PLUGINS_KEY, JSON.stringify(result.value)); } catch { /* abaikan */ }
    }
  }

  function applyTheme(entry: MarketplaceEntry | null) {
    if (entry?.theme) {
      onUpdateSettings({ marketplaceThemeId: entry.id, accentColor: entry.theme.accent });
    } else {
      onUpdateSettings({ marketplaceThemeId: '', accentColor: DEFAULT_ACCENT_COLOR });
    }
  }

  function doInstall(entry: MarketplaceEntry) {
    if (!window.confirm(
      `Pasang "${entry.name}" v${entry.version}?\nIzin: ${entry.permissions.join(', ') || 'tidak ada'}\n`
      + `Kompatibilitas: RScode >= ${entry.minAppVersion}\nChecksum integritas: ${entry.checksum}`,
    )) return;
    if (entry.kind === 'template' && entry.refId) {
      const applied = applyTemplateToProject(project, entry.refId, entry.refId);
      if (!applied.ok) { setError(applied.error); return; }
      onApplyFiles(applied.state.files, `Template "${entry.name}" ditambahkan ke folder ${entry.refId}/.`);
    }
    const result = installEntry(marketState, entry);
    if (!result.ok) { setError(result.error); return; }
    setError('');
    persistMarket(result.value);
    syncPlugin(entry, 'install');
    if (entry.kind === 'theme') applyTheme(entry);
    notify(`Terpasang: ${entry.name}`);
  }

  function doToggle(entry: MarketplaceEntry, enabled: boolean) {
    const result = setEntryEnabled(marketState, entry.id, enabled);
    if (!result.ok) { setError(result.error); return; }
    setError('');
    persistMarket(result.value);
    syncPlugin(entry, enabled ? 'enable' : 'disable');
    if (entry.kind === 'theme') {
      if (enabled) applyTheme(entry);
      else if (settings.marketplaceThemeId === entry.id) applyTheme(null);
    }
    notify(`${entry.name} ${enabled ? 'diaktifkan' : 'dinonaktifkan'}.`);
  }

  function doRemove(entry: MarketplaceEntry) {
    if (!window.confirm(`Hapus "${entry.name}" dari marketplace lokal? File template yang sudah ditambahkan tidak ikut dihapus.`)) return;
    const result = removeEntry(marketState, entry.id);
    if (!result.ok) { setError(result.error); return; }
    setError('');
    persistMarket(result.value);
    syncPlugin(entry, 'remove');
    if (entry.kind === 'theme' && settings.marketplaceThemeId === entry.id) applyTheme(null);
    notify(`Dihapus: ${entry.name}`);
  }

  function updateComments(next: ReviewComment[]) {
    setComments(next);
    saveComments(project.name, next);
  }

  function doAddComment() {
    if (!activePath) { setError('Buka file dulu untuk memberi komentar.'); return; }
    const result = addComment(comments, { path: activePath, line: commentLine, author, body: commentBody });
    if (!result.ok) { setError(result.error); return; }
    setError('');
    updateComments(result.value);
    setCommentBody('');
    notify(`Komentar ditambahkan di ${activePath}:${commentLine}.`);
  }

  function exportBundle() {
    const result = createShareBundle({ project, comments, author });
    if (!result.ok) { setError(result.error); return; }
    setError('');
    downloadJson(`${project.name || 'rscode'}.share.json`, result.value);
    notify('Bundle berbagi diekspor (proyek + komentar).');
  }

  async function importBundle(file: File) {
    const parsed = parseShareBundle(await file.text());
    if (!parsed.ok) { setError(parsed.error); setPendingBundle(null); return; }
    setError('');
    setPendingBundle(parsed.value);
    setChoices({});
  }

  function applyBundle() {
    if (!pendingBundle) return;
    const result = applyShareImport(project.files, pendingBundle, choices);
    if (!result.ok) { setError(result.error); return; }
    setError('');
    onApplyFiles(result.value.files, `Bundle dari ${pendingBundle.author} digabung: ${result.value.report.added.length} file baru, ${result.value.report.conflicts.length} konflik diselesaikan.`);
    const mergedComments = [...comments];
    for (const comment of pendingBundle.comments) {
      if (!mergedComments.some((existing) => existing.id === comment.id)) mergedComments.push(comment);
    }
    updateComments(mergedComments);
    setPendingBundle(null);
  }

  function simulate(mode: 'conflict' | 'merge') {
    const paths = Object.keys(project.files).sort();
    const first = paths[0] ?? 'catatan.txt';
    const second = paths[1] ?? 'catatan-lain.txt';
    const base = createCollabState({ ...project.files });
    const log: string[] = ['Simulasi lokal protokol sinkronisasi (bukan koneksi server):'];
    const editA = makeLocalEdit(base, 'kamu', first, `${project.files[first] ?? ''}\n// edit kamu`);
    if (!editA.ok) { setSimLog([editA.error]); return; }
    log.push(`kamu mengedit ${first} (versi ${JSON.stringify(editA.value.message.type !== 'comment-add' ? editA.value.message.version : {})}).`);
    const target = mode === 'conflict' ? first : second;
    const editB = makeLocalEdit(base, 'teman', target, `${project.files[target] ?? ''}\n// edit teman`);
    if (!editB.ok) { setSimLog([editB.error]); return; }
    log.push(`teman mengedit ${target} dari basis yang sama.`);
    const outcome = applySyncMessage(editA.value.state, editB.value.message);
    if (!outcome.ok) { setSimLog([...log, outcome.error]); return; }
    log.push(outcome.value.note);
    log.push(outcome.value.conflictPath
      ? 'Hasil: konflik terdeteksi, isi lokal dipertahankan — sama seperti pilihan mine/theirs pada impor bundle.'
      : 'Hasil: kedua edit tergabung tanpa konflik. Proyek aslimu tidak diubah oleh simulasi ini.');
    setSimLog(log);
  }

  return (
    <section className="panel" aria-label="Marketplace dan kolaborasi">
      <h2>Marketplace &amp; Kolaborasi (Phase 6)</h2>
      <p className="muted small">
        Katalog <strong>lokal</strong> (ekstensi/tema/template) dengan pemeriksaan kompatibilitas,
        izin, dan checksum integritas — belum ada server marketplace, penandatanganan, atau pembayaran.
        Kolaborasi saat ini berbasis bundle file + komentar review + simulasi protokol;
        real-time multi-pengguna butuh server (<code>docs/COLLABORATION-CONTRACT.md</code>) dan <strong>BELUM DITES</strong>.
      </p>
      {error && <p className="error" role="alert">{error}</p>}

      <h3>Marketplace lokal</h3>
      <label>Cari
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="nama, deskripsi, author…" />
      </label>
      <div className="row wrap" role="group" aria-label="Filter jenis">
        {([['all', 'Semua'], ['extension', 'Ekstensi'], ['theme', 'Tema'], ['template', 'Template']] as Array<[MarketplaceKind | 'all', string]>).map(([value, label]) => (
          <button key={value} type="button" className={kind === value ? '' : 'secondary'} onClick={() => setKind(value)}>{label}</button>
        ))}
      </div>
      {entries.length === 0 && <p className="muted small">Tidak ada entri cocok.</p>}
      {entries.map((entry) => {
        const installed = marketState[entry.id];
        const compatible = isCompatible(entry.minAppVersion);
        return (
          <article key={entry.id} className="chat">
            <strong>
              {entry.theme && <span className="theme-swatch" style={{ background: entry.theme.accent }} aria-hidden="true" />}
              {entry.name}
            </strong>
            <p className="small muted">
              {entry.kind} · v{entry.version} · oleh {entry.author} · RScode &gt;= {entry.minAppVersion}
              {!compatible && ' · TIDAK KOMPATIBEL dengan versi ini'}
              {settings.marketplaceThemeId === entry.id && ' · tema aktif'}
            </p>
            <p className="small">{entry.description}</p>
            <p className="small muted">Izin: {entry.permissions.join(', ') || 'tidak ada'} · checksum {entry.checksum}</p>
            <div className="row wrap">
              {!installed && (
                <button type="button" disabled={!compatible} onClick={() => doInstall(entry)}>Pasang</button>
              )}
              {installed?.status === 'installed-enabled' && (
                <button type="button" className="secondary" onClick={() => doToggle(entry, false)}>Nonaktifkan</button>
              )}
              {installed?.status === 'installed-disabled' && (
                <button type="button" onClick={() => doToggle(entry, true)}>Aktifkan</button>
              )}
              {installed && (
                <button type="button" className="secondary" onClick={() => doRemove(entry)}>Hapus</button>
              )}
              {installed && <span className="muted small">{installed.status === 'installed-enabled' ? 'terpasang · aktif' : 'terpasang · nonaktif'}</span>}
            </div>
          </article>
        );
      })}

      <h3>Komentar review</h3>
      <label>Nama kamu (penulis komentar &amp; bundle)
        <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="cth: Nanda" autoComplete="off" />
      </label>
      <p className="muted small">File aktif: {activePath ?? '(belum ada file terbuka)'}</p>
      <div className="grid-2">
        <label>Baris
          <input type="number" min={1} value={commentLine} onChange={(e) => setCommentLine(Number(e.target.value))} />
        </label>
      </div>
      <label>Komentar
        <textarea value={commentBody} onChange={(e) => setCommentBody(e.target.value)} rows={3} placeholder="Catatan review untuk baris ini…" />
      </label>
      <button type="button" onClick={doAddComment}>Tambah Komentar</button>
      <ul className="result-list">
        {comments.map((comment) => (
          <li key={comment.id}>
            <button type="button" className="result-item" onClick={() => onOpenFile(comment.path)}>
              <strong>{comment.path}:{comment.line}</strong>
              <span>{comment.author}: {comment.body}{comment.resolved ? ' (selesai)' : ''}</span>
            </button>
            <button type="button" className="secondary compact-button" onClick={() => {
              const result = resolveComment(comments, comment.id, !comment.resolved);
              if (result.ok) updateComments(result.value);
            }}>{comment.resolved ? 'Buka lagi' : 'Selesai'}</button>
            <button type="button" className="secondary compact-button" onClick={() => {
              const result = deleteComment(comments, comment.id);
              if (result.ok) updateComments(result.value);
            }}>Hapus</button>
          </li>
        ))}
      </ul>
      {comments.length === 0 && <p className="muted small">Belum ada komentar pada proyek ini.</p>}

      <h3>Berbagi proyek (bundle)</h3>
      <p className="muted small">
        Ekspor proyek + komentar sebagai satu file JSON ber-checksum dengan author dan waktu.
        Saat impor, file yang sama dengan isi berbeda menjadi konflik dan kamu memilih
        punyaku/punya mereka per file — tidak ada penimpaan diam-diam.
      </p>
      <div className="row wrap">
        <button type="button" onClick={exportBundle}>Ekspor Bundle</button>
        <button type="button" className="secondary" onClick={() => bundleRef.current?.click()}>Impor Bundle…</button>
        <input ref={bundleRef} type="file" accept="application/json,.json" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void importBundle(file);
          event.target.value = '';
        }} />
      </div>
      {pendingBundle && conflictReport && (
        <div className="chat">
          <strong>Bundle dari {pendingBundle.author}</strong>
          <p className="small muted">
            Diekspor {new Date(pendingBundle.exportedAt).toLocaleString('id-ID')} · proyek “{pendingBundle.project.name}” ·{' '}
            {conflictReport.added.length} file baru · {conflictReport.identical.length} sama ·{' '}
            {conflictReport.conflicts.length} konflik · {pendingBundle.comments.length} komentar
          </p>
          {conflictReport.added.length > 0 && <p className="small">Baru: {conflictReport.added.join(', ')}</p>}
          {conflictReport.conflicts.map((path) => (
            <label key={path}>Konflik {path}
              <select value={choices[path] ?? ''} onChange={(e) => setChoices({
                ...choices, [path]: e.target.value === 'theirs' ? 'theirs' : 'mine',
              })}>
                <option value="" disabled>Pilih…</option>
                <option value="mine">Pertahankan punyaku</option>
                <option value="theirs">Pakai punya {pendingBundle.author}</option>
              </select>
            </label>
          ))}
          <div className="row wrap">
            <button type="button" onClick={applyBundle}>Gabungkan Bundle</button>
            <button type="button" className="secondary" onClick={() => setPendingBundle(null)}>Batal</button>
          </div>
        </div>
      )}

      <h3>Simulasi sinkronisasi real-time</h3>
      <p className="muted small">
        Reducer protokol lokal dengan version counter per aktor (vector-clock-ish).
        Ini simulasi di perangkat ini — bukan koneksi ke pengguna lain. Transport,
        presence, dan izin tim butuh server dan BELUM DITES.
      </p>
      <div className="row wrap">
        <button type="button" className="secondary" onClick={() => simulate('merge')}>Simulasi: edit file berbeda</button>
        <button type="button" className="secondary" onClick={() => simulate('conflict')}>Simulasi: edit file sama</button>
      </div>
      {simLog.length > 0 && <pre className="diff-output">{simLog.join('\n')}</pre>}
    </section>
  );
}
