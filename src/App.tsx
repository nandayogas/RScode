import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor } from './components/CodeEditor';
import { AiPanel } from './components/AiPanel';
import {
  baseName,
  createFile,
  createFolder,
  defaultProject,
  deleteEntry,
  isValidProjectState,
  listTree,
  renameEntry,
  writeFile,
  type ProjectState,
} from './lib/fs';
import { buildPreviewDocument } from './lib/preview';
import { runVirtualCommand } from './lib/terminal';
import { findInFiles, replaceAllInFiles, replaceOneInFiles, type SearchMatch } from './lib/search';
import { CommandRegistry, type Command } from './lib/commands';
import { loadSettings, saveSettings, type Settings } from './lib/settings';
import { TEMPLATES, applyTemplateToProject, createProjectFromTemplate } from './lib/templates';
import {
  commitStaged,
  createBranch,
  diffWorkingTree,
  gitLog,
  gitStatus,
  initGit,
  isValidGitState,
  stageFiles,
  switchBranch,
  unstageAll,
  type GitState,
} from './lib/git';
import { LocalStorageProjectStorage, type PersistedProject } from './lib/storage';

type Panel = 'files' | 'editor' | 'preview' | 'terminal' | 'ai' | 'tools' | 'search' | 'git' | 'settings' | 'templates';
const GIT_KEY = 'rscode.git.v1';
const projectStorage = new LocalStorageProjectStorage(localStorage);

function loadInitial(): PersistedProject {
  const persisted = projectStorage.loadSync();
  if (persisted) return persisted;
  const project = defaultProject();
  return { project, openTabs: ['index.html'], activePath: 'index.html', savedAt: '' };
}

function loadGit(): GitState | null {
  try {
    const raw = localStorage.getItem(GIT_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidGitState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export default function App() {
  const initial = useMemo(loadInitial, []);
  const [project, setProject] = useState<ProjectState>(initial.project);
  const [openTabs, setOpenTabs] = useState<string[]>(initial.openTabs);
  const [activePath, setActivePath] = useState<string | null>(initial.activePath);
  const [panel, setPanel] = useState<Panel>('editor');
  const [status, setStatus] = useState(initial.savedAt ? `Dipulihkan dari autosave ${new Date(initial.savedAt).toLocaleString('id-ID')}` : 'Proyek contoh siap');
  const [terminalLines, setTerminalLines] = useState<string[]>(['RScode virtual terminal — ketik "help". Bukan shell Android.']);
  const [terminalInput, setTerminalInput] = useState('');
  const [cwd, setCwd] = useState('');
  const [previewNonce, setPreviewNonce] = useState(0);
  const importRef = useRef<HTMLInputElement | null>(null);

  // Phase 2 state
  const [settings, setSettings] = useState<Settings>(() => loadSettings(localStorage));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchReplacement, setSearchReplacement] = useState('');
  const [searchCase, setSearchCase] = useState(false);
  const [searchWholeWord, setSearchWholeWord] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchMatches, setSearchMatches] = useState<SearchMatch[]>([]);
  const [searchError, setSearchError] = useState('');
  const [git, setGit] = useState<GitState | null>(loadGit);
  const [commitMessage, setCommitMessage] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [showDiff, setShowDiff] = useState(false);
  const [templatePrefix, setTemplatePrefix] = useState('');

  useEffect(() => {
    const payload: PersistedProject = { project, openTabs, activePath, savedAt: new Date().toISOString() };
    const timer = window.setTimeout(() => {
      projectStorage
        .save(payload)
        .then(() => setStatus(`Autosave ${new Date(payload.savedAt).toLocaleTimeString('id-ID')}`))
        .catch(() => setStatus('Autosave gagal: penyimpanan lokal penuh/tidak tersedia'));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activePath, openTabs, project]);

  useEffect(() => {
    try {
      if (git) localStorage.setItem(GIT_KEY, JSON.stringify(git));
      else localStorage.removeItem(GIT_KEY);
    } catch {
      setStatus('Gagal menyimpan state Git lokal: penyimpanan penuh/tidak tersedia');
    }
  }, [git]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteQuery('');
        setPaletteOpen((open) => !open);
      }
      if (event.key === 'Escape') setPaletteOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const tree = useMemo(() => listTree(project), [project]);
  const previewDocument = useMemo(() => buildPreviewDocument(project), [project]);
  const searchOptions = { caseSensitive: searchCase, wholeWord: searchWholeWord, regex: searchRegex };
  const gitEntries = useMemo(() => (git ? gitStatus(git, project.files) : []), [git, project.files]);
  const gitHistory = useMemo(() => (git ? gitLog(git) : []), [git]);

  function openFile(path: string) {
    setOpenTabs((tabs) => (tabs.includes(path) ? tabs : [...tabs, path]));
    setActivePath(path);
    setPanel('editor');
  }

  function closeTab(path: string) {
    setOpenTabs((tabs) => {
      const next = tabs.filter((tab) => tab !== path);
      if (activePath === path) setActivePath(next[next.length - 1] ?? null);
      return next;
    });
  }

  function applyResult(result: ReturnType<typeof createFile>, success: string) {
    if (!result.ok) {
      setStatus(result.error);
      return false;
    }
    setProject(result.state);
    setStatus(success);
    return true;
  }

  function promptCreate(kind: 'file' | 'folder') {
    const path = window.prompt(kind === 'file' ? 'Path file baru, contoh: src/app.ts' : 'Path folder baru, contoh: src/komponen');
    if (!path) return;
    const result = kind === 'file' ? createFile(project, path, '') : createFolder(project, path);
    if (applyResult(result, `${kind === 'file' ? 'File' : 'Folder'} dibuat: ${path}`) && kind === 'file' && result.ok) {
      const created = Object.keys(result.state.files).find((file) => project.files[file] === undefined);
      if (created) openFile(created);
    }
  }

  function promptRename(path: string) {
    const nextPath = window.prompt('Path baru:', path);
    if (!nextPath || nextPath === path) return;
    const result = renameEntry(project, path, nextPath);
    if (!applyResult(result, `Diubah nama: ${path} → ${nextPath}`) || !result.ok) return;
    setOpenTabs((tabs) => tabs.map((tab) => (tab === path ? nextPath : tab.startsWith(`${path}/`) ? `${nextPath}${tab.slice(path.length)}` : tab)));
    if (activePath === path) setActivePath(nextPath);
    else if (activePath?.startsWith(`${path}/`)) setActivePath(`${nextPath}${activePath.slice(path.length)}`);
  }

  function confirmDelete(path: string) {
    if (!window.confirm(`Hapus "${path}" beserta isinya? Tindakan ini tidak bisa dibatalkan dari UI.`)) return;
    const result = deleteEntry(project, path);
    if (!applyResult(result, `Dihapus: ${path}`)) return;
    setOpenTabs((tabs) => tabs.filter((tab) => tab !== path && !tab.startsWith(`${path}/`)));
    if (activePath === path || activePath?.startsWith(`${path}/`)) setActivePath(null);
  }

  function exportProject() {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${project.name || 'rscode-project'}.rscode.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus('Proyek diekspor sebagai JSON');
  }

  function replaceWholeProject(next: ProjectState, message: string) {
    setProject(next);
    const first = Object.keys(next.files).sort()[0] ?? null;
    setOpenTabs(first ? [first] : []);
    setActivePath(first);
    setGit(null);
    setStatus(`${message} State Git lokal direset untuk proyek baru ini.`);
  }

  async function importProject(file: File) {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isValidProjectState(parsed)) throw new Error('Format proyek tidak valid.');
      replaceWholeProject(parsed, `Proyek diimpor: ${parsed.name}.`);
    } catch (caught) {
      setStatus(caught instanceof Error ? caught.message : 'Impor gagal.');
    }
  }

  function submitTerminal() {
    const command = terminalInput;
    const result = runVirtualCommand(project, cwd, command);
    setProject(result.state);
    setCwd(result.cwd);
    setTerminalInput('');
    setTerminalLines((lines) => result.clear ? [] : [...lines, `$ ${command}`, ...(result.output ? result.output.split('\n') : [])]);
  }

  function updateSettings(patch: Partial<Settings>) {
    setSettings((current) => saveSettings(localStorage, { ...current, ...patch }));
  }

  function runSearch() {
    const result = findInFiles(project.files, searchQuery, searchOptions);
    if (!result.ok) {
      setSearchError(result.error);
      setSearchMatches([]);
      return;
    }
    setSearchError('');
    setSearchMatches(result.matches);
    setStatus(`Pencarian: ${result.matches.length} kecocokan`);
  }

  function replaceAll() {
    if (!window.confirm(`Ganti semua kecocokan "${searchQuery}" di seluruh proyek?`)) return;
    const result = replaceAllInFiles(project.files, searchQuery, searchReplacement, searchOptions);
    if (!result.ok) {
      setSearchError(result.error);
      return;
    }
    setProject({ ...project, files: result.files });
    setSearchMatches([]);
    setStatus(`Diganti ${result.totalReplacements} kecocokan di ${Object.keys(result.perFile).length} file`);
  }

  function replaceOne(match: SearchMatch) {
    const result = replaceOneInFiles(project.files, searchQuery, searchReplacement, match, searchOptions);
    if (!result.ok) {
      setSearchError(result.error);
      return;
    }
    setProject({ ...project, files: result.files });
    setStatus(`Diganti 1 kecocokan di ${match.path}:${match.line}`);
    const refreshed = findInFiles(result.files, searchQuery, searchOptions);
    setSearchMatches(refreshed.ok ? refreshed.matches : []);
  }

  function addTemplate(templateId: string) {
    const prefix = templatePrefix.trim() || templateId;
    const result = applyTemplateToProject(project, templateId, prefix);
    if (applyResult(result, `Template ditambahkan ke folder ${prefix}/`)) setPanel('files');
  }

  function newProjectFromTemplate(templateId: string, templateName: string) {
    if (!window.confirm(`Buat proyek baru dari template "${templateName}"? Proyek saat ini (${project.name}) akan diganti. Ekspor dulu bila perlu.`)) return;
    const created = createProjectFromTemplate(templateId);
    if (!created) {
      setStatus(`Template tidak ditemukan: ${templateId}`);
      return;
    }
    replaceWholeProject(created, `Proyek baru dari template ${templateName}.`);
    setPanel('editor');
  }

  function doCommit() {
    if (!git) return;
    const result = commitStaged(git, commitMessage);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    setGit(result.value.git);
    setCommitMessage('');
    setStatus(`Commit ${result.value.commit.id}: ${result.value.commit.message}`);
  }

  function doSwitchBranch(name: string) {
    if (!git) return;
    const result = switchBranch(git, name, project.files);
    if (!result.ok) {
      setStatus(result.error);
      return;
    }
    setGit(result.value.git);
    setProject({ ...project, files: result.value.files });
    setOpenTabs((tabs) => tabs.filter((tab) => result.value.files[tab] !== undefined));
    if (activePath && result.value.files[activePath] === undefined) setActivePath(null);
    setStatus(
      result.value.carriedChanges.length
        ? `Pindah ke branch ${name}; perubahan belum commit dibawa: ${result.value.carriedChanges.join(', ')}`
        : `Pindah ke branch ${name}`,
    );
  }

  const commands: Command[] = [
    { id: 'file.new', title: 'File Baru', category: 'File', keywords: ['create', 'buat'], run: () => promptCreate('file') },
    { id: 'folder.new', title: 'Folder Baru', category: 'File', keywords: ['create', 'buat'], run: () => promptCreate('folder') },
    { id: 'project.export', title: 'Ekspor Proyek JSON', category: 'File', keywords: ['download', 'backup'], run: exportProject },
    { id: 'project.import', title: 'Impor Proyek JSON', category: 'File', keywords: ['upload', 'restore'], run: () => importRef.current?.click() },
    { id: 'view.files', title: 'Buka File Explorer', category: 'Tampilan', run: () => setPanel('files') },
    { id: 'view.editor', title: 'Buka Editor', category: 'Tampilan', run: () => setPanel('editor') },
    { id: 'view.preview', title: 'Buka Preview', category: 'Tampilan', run: () => setPanel('preview') },
    { id: 'view.terminal', title: 'Buka Terminal Virtual', category: 'Tampilan', run: () => setPanel('terminal') },
    { id: 'view.ai', title: 'Buka Panel AI', category: 'Tampilan', run: () => setPanel('ai') },
    { id: 'view.search', title: 'Cari & Ganti Lintas File', category: 'Tampilan', keywords: ['search', 'replace', 'find'], run: () => setPanel('search') },
    { id: 'view.git', title: 'Buka Git Lokal', category: 'Tampilan', keywords: ['commit', 'branch', 'version'], run: () => setPanel('git') },
    { id: 'view.templates', title: 'Template Proyek', category: 'Tampilan', keywords: ['starter', 'contoh'], run: () => setPanel('templates') },
    { id: 'view.settings', title: 'Pengaturan Editor', category: 'Tampilan', keywords: ['theme', 'font', 'tema'], run: () => setPanel('settings') },
    {
      id: 'settings.theme.toggle',
      title: settings.theme === 'dark' ? 'Tema Terang' : 'Tema Gelap',
      category: 'Pengaturan',
      keywords: ['theme', 'light', 'dark'],
      run: () => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' }),
    },
    ...Object.keys(project.files).sort().map((path) => ({
      id: `open:${path}`,
      title: `Buka ${path}`,
      category: 'File',
      run: () => openFile(path),
    })),
  ];
  const registry = new CommandRegistry();
  for (const command of commands) registry.register(command);
  const paletteCommands = registry.filter(paletteQuery);

  function runPaletteCommand(command: Command) {
    setPaletteOpen(false);
    setPaletteQuery('');
    registry.execute(command.id);
  }

  const sidePanels: Panel[] = ['preview', 'terminal', 'ai', 'tools', 'search', 'git', 'settings', 'templates'];

  return (
    <div className={`app-shell theme-${settings.theme}`}>
      <header className="topbar">
        <div>
          <strong>RScode</strong>
          <span>Your Phone Is Your Development Machine</span>
        </div>
        <button type="button" className="secondary palette-button" onClick={() => { setPaletteQuery(''); setPaletteOpen(true); }}>
          Perintah <kbd>Ctrl+K</kbd>
        </button>
        <span className="status" role="status">{status}</span>
      </header>

      {paletteOpen && (
        <div className="palette-backdrop" role="presentation" onClick={() => setPaletteOpen(false)}>
          <div className="palette" role="dialog" aria-label="Command palette" onClick={(event) => event.stopPropagation()}>
            <input
              autoFocus
              value={paletteQuery}
              onChange={(event) => setPaletteQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && paletteCommands[0]) runPaletteCommand(paletteCommands[0]);
              }}
              placeholder="Ketik perintah atau nama file…"
              aria-label="Cari perintah"
            />
            <ul className="palette-list">
              {paletteCommands.slice(0, 30).map((command) => (
                <li key={command.id}>
                  <button type="button" onClick={() => runPaletteCommand(command)}>
                    <span>{command.title}</span>
                    {command.category && <small>{command.category}</small>}
                  </button>
                </li>
              ))}
              {paletteCommands.length === 0 && <li className="muted small">Tidak ada perintah cocok.</li>}
            </ul>
          </div>
        </div>
      )}

      <main className="workspace">
        <aside className={`sidebar panel-section ${panel === 'files' ? 'mobile-visible' : ''}`} aria-label="File explorer">
          <div className="section-head">
            <h2>{project.name}</h2>
            <div className="row compact">
              <button type="button" onClick={() => promptCreate('file')}>+ File</button>
              <button type="button" className="secondary" onClick={() => promptCreate('folder')}>+ Folder</button>
            </div>
          </div>
          <div className="row compact wrap">
            <button type="button" className="secondary" onClick={exportProject}>Ekspor JSON</button>
            <button type="button" className="secondary" onClick={() => importRef.current?.click()}>Impor JSON</button>
            <button type="button" className="secondary" onClick={() => setPanel('templates')}>Template</button>
            <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importProject(file);
              event.target.value = '';
            }} />
          </div>
          <ul className="tree">
            {tree.map((entry) => (
              <li key={`${entry.type}:${entry.path}`} style={{ paddingLeft: `${0.5 + entry.depth * 1.1}rem` }}>
                <button type="button" className={`tree-item ${activePath === entry.path ? 'active' : ''}`} onClick={() => entry.type === 'file' && openFile(entry.path)}>
                  <span aria-hidden="true">{entry.type === 'folder' ? '▸' : '·'}</span> {entry.name}
                </button>
                <span className="tree-actions">
                  <button type="button" className="icon" title={`Ubah nama ${entry.path}`} onClick={() => promptRename(entry.path)}>✎</button>
                  <button type="button" className="icon danger" title={`Hapus ${entry.path}`} onClick={() => confirmDelete(entry.path)}>×</button>
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">Filesystem virtual tersimpan di localStorage perangkat ini. Storage Android asli (SAF/app-private) belum terhubung — lihat docs/PHASE2.md.</p>
        </aside>

        <section className={`editor-area panel-section ${panel === 'editor' ? 'mobile-visible' : ''}`} aria-label="Editor">
          <div className="tabs" role="tablist" aria-label="File terbuka">
            {openTabs.map((path) => (
              <span key={path} className={`tab ${activePath === path ? 'active' : ''}`}>
                <button type="button" role="tab" aria-selected={activePath === path} onClick={() => setActivePath(path)}>{baseName(path)}</button>
                <button type="button" className="icon" aria-label={`Tutup ${path}`} onClick={() => closeTab(path)}>×</button>
              </span>
            ))}
          </div>
          {activePath && project.files[activePath] !== undefined ? (
            <CodeEditor path={activePath} value={project.files[activePath]} settings={settings} onChange={(path, value) => {
              const result = writeFile(project, path, value);
              if (result.ok) setProject(result.state);
            }} />
          ) : (
            <div className="empty"><h2>Belum ada file terbuka</h2><p>Buka file dari explorer atau buat file baru.</p></div>
          )}
        </section>

        <section className={`side-panel panel-section ${sidePanels.includes(panel) ? 'mobile-visible' : ''}`}>
          {panel === 'preview' && (
            <section className="panel preview-panel" aria-label="Preview">
              <div className="section-head"><h2>Preview</h2><button type="button" onClick={() => setPreviewNonce((value) => value + 1)}>Muat ulang</button></div>
              <p className="muted small">Iframe sandbox tanpa allow-same-origin.</p>
              <iframe key={previewNonce} title="Preview proyek" sandbox="allow-scripts" srcDoc={previewDocument} />
            </section>
          )}
          {panel === 'terminal' && (
            <section className="panel terminal-panel" aria-label="Terminal virtual">
              <h2>Terminal Virtual</h2>
              <p className="muted small">Bukan shell Android. Perintah hanya bekerja di filesystem virtual proyek.</p>
              <pre className="terminal-output">{terminalLines.join('\n')}</pre>
              <form className="terminal-form" onSubmit={(event) => { event.preventDefault(); submitTerminal(); }}>
                <span>/{cwd} $</span>
                <input value={terminalInput} onChange={(event) => setTerminalInput(event.target.value)} placeholder="help" autoComplete="off" aria-label="Perintah terminal virtual" />
                <button type="submit">Jalankan</button>
              </form>
            </section>
          )}
          {panel === 'ai' && (
            <AiPanel
              projectName={project.name}
              filePaths={Object.keys(project.files).sort()}
              activePath={activePath}
              activeContent={activePath ? project.files[activePath] ?? '' : ''}
            />
          )}
          {panel === 'search' && (
            <section className="panel" aria-label="Cari dan ganti lintas file">
              <h2>Cari &amp; Ganti Lintas File</h2>
              <label>Kata / pola
                <input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="yang dicari" />
              </label>
              <label>Ganti dengan
                <input value={searchReplacement} onChange={(event) => setSearchReplacement(event.target.value)} placeholder="pengganti ($1 untuk grup regex)" />
              </label>
              <div className="row wrap">
                <label className="check"><input type="checkbox" checked={searchCase} onChange={(e) => setSearchCase(e.target.checked)} /> Case sensitive</label>
                <label className="check"><input type="checkbox" checked={searchWholeWord} onChange={(e) => setSearchWholeWord(e.target.checked)} /> Kata utuh</label>
                <label className="check"><input type="checkbox" checked={searchRegex} onChange={(e) => setSearchRegex(e.target.checked)} /> Regex</label>
              </div>
              <div className="row wrap">
                <button type="button" onClick={runSearch}>Cari</button>
                <button type="button" className="secondary" onClick={replaceAll}>Ganti Semua</button>
              </div>
              {searchError && <p className="error" role="alert">{searchError}</p>}
              <ul className="result-list">
                {searchMatches.slice(0, 200).map((match) => (
                  <li key={`${match.path}:${match.index}`}>
                    <button type="button" className="result-item" onClick={() => openFile(match.path)}>
                      <strong>{match.path}:{match.line}:{match.column}</strong>
                      <span>{match.lineText.trim()}</span>
                    </button>
                    <button type="button" className="secondary compact-button" onClick={() => replaceOne(match)}>Ganti</button>
                  </li>
                ))}
              </ul>
              {searchMatches.length > 200 && <p className="muted small">Menampilkan 200 pertama dari {searchMatches.length} kecocokan.</p>}
            </section>
          )}
          {panel === 'git' && (
            <section className="panel" aria-label="Git lokal">
              <h2>Git Lokal</h2>
              <p className="muted small">
                Version control lokal berbasis snapshot, kompatibel dengan Git <em>dalam konsep</em> (init/status/diff/stage/commit/branch).
                Ini bukan protokol/format Git asli: tidak ada remote, clone, pull, push, atau merge.
              </p>
              {!git && (
                <button type="button" onClick={() => { setGit(initGit()); setStatus('Git lokal diinisialisasi (branch main)'); }}>
                  Inisialisasi Git Lokal
                </button>
              )}
              {git && (
                <>
                  <p className="small">Branch aktif: <strong>{git.currentBranch}</strong> · {gitHistory.length} commit</p>
                  <h3>Status</h3>
                  {gitEntries.length === 0 && <p className="muted small">Bersih — tidak ada perubahan dari commit terakhir.</p>}
                  <ul className="result-list">
                    {gitEntries.map((entry) => (
                      <li key={entry.path}>
                        <span className={`git-state git-${entry.state}`}>{entry.state}</span>
                        <span className="grow">{entry.path}{entry.staged ? ' (staged)' : ''}</span>
                        {!entry.staged && (
                          <button type="button" className="secondary compact-button" onClick={() => setGit(stageFiles(git, project.files, [entry.path]))}>Stage</button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="row wrap">
                    <button type="button" className="secondary" onClick={() => setGit(stageFiles(git, project.files))}>Stage Semua</button>
                    <button type="button" className="secondary" onClick={() => setGit(unstageAll(git))}>Unstage Semua</button>
                    <button type="button" className="secondary" onClick={() => setShowDiff((value) => !value)}>{showDiff ? 'Sembunyikan Diff' : 'Lihat Diff'}</button>
                  </div>
                  {showDiff && <pre className="diff-output">{diffWorkingTree(git, project.files) || '(tidak ada diff)'}</pre>}
                  <label>Pesan commit
                    <input value={commitMessage} onChange={(event) => setCommitMessage(event.target.value)} placeholder="cth: tambah halaman utama" />
                  </label>
                  <button type="button" onClick={doCommit}>Commit Perubahan Ter-stage</button>
                  <h3>Branch</h3>
                  <div className="row wrap">
                    {Object.keys(git.branches).sort().map((name) => (
                      <button key={name} type="button" className={name === git.currentBranch ? '' : 'secondary'} onClick={() => doSwitchBranch(name)}>
                        {name === git.currentBranch ? `● ${name}` : name}
                      </button>
                    ))}
                  </div>
                  <label>Branch baru
                    <input value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="cth: fitur-login" />
                  </label>
                  <button type="button" className="secondary" onClick={() => {
                    const result = createBranch(git, newBranch);
                    if (!result.ok) setStatus(result.error);
                    else { setGit(result.value); setNewBranch(''); setStatus(`Branch dibuat: ${newBranch.trim()}`); }
                  }}>Buat Branch</button>
                  <h3>Riwayat Commit</h3>
                  {gitHistory.length === 0 && <p className="muted small">Belum ada commit.</p>}
                  <ul className="result-list">
                    {gitHistory.map((commit) => (
                      <li key={commit.id}>
                        <span className="grow"><strong>{commit.id}</strong> {commit.message}<br />
                          <small className="muted">{new Date(commit.createdAt).toLocaleString('id-ID')} · {Object.keys(commit.files).length} file</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
          {panel === 'templates' && (
            <section className="panel" aria-label="Template proyek">
              <h2>Template Proyek</h2>
              <p className="muted small">“Tambahkan” memasukkan file template ke folder baru tanpa menimpa file yang ada. “Proyek baru” mengganti proyek saat ini setelah konfirmasi.</p>
              <label>Folder tujuan (untuk Tambahkan)
                <input value={templatePrefix} onChange={(event) => setTemplatePrefix(event.target.value)} placeholder="kosong = nama template" />
              </label>
              {TEMPLATES.map((template) => (
                <article key={template.id} className="chat">
                  <strong>{template.name}</strong>
                  <p className="small muted">{template.description}</p>
                  <p className="small muted">{Object.keys(template.files).join(', ')}</p>
                  <div className="row wrap">
                    <button type="button" onClick={() => addTemplate(template.id)}>Tambahkan ke Proyek</button>
                    <button type="button" className="secondary" onClick={() => newProjectFromTemplate(template.id, template.name)}>Proyek Baru</button>
                  </div>
                </article>
              ))}
            </section>
          )}
          {panel === 'settings' && (
            <section className="panel" aria-label="Pengaturan">
              <h2>Pengaturan</h2>
              <label>Tema
                <select value={settings.theme} onChange={(event) => updateSettings({ theme: event.target.value === 'light' ? 'light' : 'dark' })}>
                  <option value="dark">Gelap</option>
                  <option value="light">Terang</option>
                </select>
              </label>
              <label>Ukuran font editor: {settings.fontSize}px
                <input type="range" min={10} max={24} value={settings.fontSize} onChange={(event) => updateSettings({ fontSize: Number(event.target.value) })} />
              </label>
              <label>Ukuran tab
                <select value={settings.tabSize} onChange={(event) => updateSettings({ tabSize: Number(event.target.value) })}>
                  {[2, 4, 8].map((size) => <option key={size} value={size}>{size} spasi</option>)}
                </select>
              </label>
              <label className="check">
                <input type="checkbox" checked={settings.wordWrap} onChange={(event) => updateSettings({ wordWrap: event.target.checked })} />
                Word wrap editor
              </label>
              <p className="muted small">Pengaturan tersimpan di localStorage perangkat ini. Mengubah pengaturan editor mereset riwayat undo editor (isi file tidak berubah).</p>
            </section>
          )}
          {(panel === 'tools' || !sidePanels.includes(panel)) && (
            <section className="panel desktop-hint">
              <h2>Phase 2 — Core IDE</h2>
              <p>Search/replace lintas file, command palette (Ctrl+K), template proyek, Git lokal berbasis snapshot, dan pengaturan editor sudah terintegrasi di frontend ini.</p>
              <p className="muted">Storage Android asli dan Git remote/protokol asli belum terhubung; uji perangkat: <strong>BELUM DITES</strong>. Lihat docs/PHASE2.md.</p>
              <div className="row wrap">
                <button type="button" onClick={() => setPanel('search')}>Cari &amp; Ganti</button>
                <button type="button" className="secondary" onClick={() => setPanel('git')}>Git Lokal</button>
                <button type="button" className="secondary" onClick={() => setPanel('templates')}>Template</button>
                <button type="button" className="secondary" onClick={() => setPanel('settings')}>Pengaturan</button>
                <button type="button" className="secondary" onClick={() => setPanel('preview')}>Preview</button>
                <button type="button" className="secondary" onClick={() => setPanel('terminal')}>Terminal</button>
                <button type="button" className="secondary" onClick={() => setPanel('ai')}>AI</button>
              </div>
            </section>
          )}
        </section>
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        {([['files', 'Files'], ['editor', 'Editor'], ['preview', 'Preview'], ['terminal', 'Terminal'], ['ai', 'AI'], ['tools', 'Lainnya']] as Array<[Panel, string]>).map(([value, label]) => (
          <button key={value} type="button" className={panel === value ? 'active' : ''} onClick={() => setPanel(value)}>{label}</button>
        ))}
      </nav>
    </div>
  );
}
