import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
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
import {
  ApiStudioPanel, DatabasePanel, DiagnosticsPanel, PluginsPanel, SecurityPanel, VisualPanel,
} from './components/AdvancedPanels';
import { CloudPanel, EcosystemPanel } from './components/CloudEcosystemPanels';
import type { WorkspaceSnapshot } from './lib/cloud';
import { checkPrivacyPolicyUrl } from './lib/ecosystem';

type Panel = 'files' | 'editor' | 'preview' | 'terminal' | 'ai' | 'tools' | 'search' | 'git' | 'settings' | 'templates'
  | 'diagnostics' | 'visual' | 'api' | 'database' | 'plugins' | 'security' | 'cloud' | 'ecosystem';

const ICON_PATHS: Record<string, string> = {
  files: 'M4 5a2 2 0 0 1 2-2h4l2 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z',
  editor: 'M8 6l-5 6 5 6M16 6l5 6-5 6',
  preview: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  terminal: 'M4 5h16v14H4z M7 9l3 3-3 3M12 15h5',
  ai: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  more: 'M4 7h16M4 12h16M4 17h16',
  search: 'M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12z M15.5 15.5L21 21',
  git: 'M7 4v13M7 8c6 0 10-1 10-4M17 13a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M7 17a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  template: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1',
  diagnostics: 'M5 19V10M12 19V5M19 19v-8',
  visual: 'M4 5h16v11H4zM4 20h16M9 9l3 3-3 3',
  api: 'M8 7l-4 5 4 5M16 7l4 5-4 5M13 4l-2 16',
  database: 'M12 4c5 0 8 1.3 8 3s-3 3-8 3-8-1.3-8-3 3-3 8-3z M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7 M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  plugin: 'M9 4v4M15 4v4M7 8h10v5a5 5 0 0 1-10 0zM12 18v3',
  security: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4',
  cloud: 'M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 12a3.5 3.5 0 0 0 1 6z',
  store: 'M4 8l1.5-4h13L20 8M4 8h16v3a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-4-3zM6 14v7h12v-7',
  command: 'M9 4H6a2 2 0 0 0-2 2v3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3',
  menu: 'M4 7h16M4 12h10M4 17h16',
  monitor: 'M3 5h18v11H3zM9 20h6M12 16v4',
  phone: 'M8 3h8v18H8zM11 18h2',
  close: 'M6 6l12 12M18 6L6 18',
};

function Icon({ name }: { name: string }) {
  return (
    <svg className="icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name] ?? ICON_PATHS.more} />
    </svg>
  );
}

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

  const [settings, setSettings] = useState<Settings>(() => loadSettings(localStorage));
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wideScreen, setWideScreen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1024);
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
  const [privacyDraft, setPrivacyDraft] = useState<string | null>(null);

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
      if (event.key === 'Escape') { setPaletteOpen(false); setDrawerOpen(false); }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)');
    const update = () => setWideScreen(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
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

  function restoreSnapshot(snapshot: WorkspaceSnapshot) {
    setProject(snapshot.project);
    const first = Object.keys(snapshot.project.files).sort()[0] ?? null;
    setOpenTabs(first ? [first] : []);
    setActivePath(first);
    setGit(snapshot.git);
    setSettings(saveSettings(localStorage, snapshot.settings));
    setPrivacyDraft(null);
    setStatus(`Snapshot dipulihkan: ${snapshot.project.name} (${new Date(snapshot.createdAt).toLocaleString('id-ID')}).`);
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

  function applyAiFiles(nextFiles: Record<string, string>, message: string) {
    const folders = new Set(project.folders);
    for (const path of Object.keys(nextFiles)) {
      const parts = path.split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i += 1) folders.add(parts.slice(0, i).join('/'));
    }
    setProject({ ...project, files: nextFiles, folders: [...folders].sort((a, b) => a.localeCompare(b)) });
    setOpenTabs((tabs) => tabs.filter((tab) => nextFiles[tab] !== undefined));
    if (activePath && nextFiles[activePath] === undefined) setActivePath(Object.keys(nextFiles).sort()[0] ?? null);
    setStatus(message);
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

  const desktopMode = settings.layoutMode === 'desktop' || (settings.layoutMode === 'auto' && wideScreen);
  function toggleLayout() {
    updateSettings({ layoutMode: desktopMode ? 'mobile' : 'desktop' });
  }
  function goPanel(target: Panel) {
    setPanel(target);
    setDrawerOpen(false);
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
    { id: 'view.diagnostics', title: 'Diagnostics & Simbol', category: 'Alat', keywords: ['lsp', 'outline', 'rename', 'definisi'], run: () => setPanel('diagnostics') },
    { id: 'view.visual', title: 'Visual Builder', category: 'Alat', keywords: ['blok', 'halaman', 'desain'], run: () => setPanel('visual') },
    { id: 'view.api', title: 'API Studio', category: 'Alat', keywords: ['http', 'request', 'rest'], run: () => setPanel('api') },
    { id: 'view.database', title: 'Database Lokal', category: 'Alat', keywords: ['sql', 'tabel', 'query'], run: () => setPanel('database') },
    { id: 'view.plugins', title: 'Plugin', category: 'Alat', keywords: ['extension', 'ekstensi', 'sandbox'], run: () => setPanel('plugins') },
    { id: 'view.security', title: 'Keamanan & Performa', category: 'Alat', keywords: ['scanner', 'secret', 'profiler'], run: () => setPanel('security') },
    { id: 'view.cloud', title: 'Cloud & Remote Build', category: 'Cloud', keywords: ['github', 'actions', 'apk', 'artifact', 'snapshot', 'backup', 'deployment', 'biaya'], run: () => setPanel('cloud') },
    { id: 'view.ecosystem', title: 'Marketplace & Kolaborasi', category: 'Ekosistem', keywords: ['marketplace', 'tema', 'extension', 'komentar', 'share', 'bundle', 'kolaborasi'], run: () => setPanel('ecosystem') },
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

  const sidePanels: Panel[] = ['preview', 'terminal', 'ai', 'tools', 'search', 'git', 'settings', 'templates', 'diagnostics', 'visual', 'api', 'database', 'plugins', 'security', 'cloud', 'ecosystem'];
  const advancedProps = {
    files: project.files,
    activePath,
    onOpenFile: openFile,
    onApplyFiles: applyAiFiles,
    notify: setStatus,
  };

  return (
    <div className={`app-shell theme-${settings.theme} ${desktopMode ? 'layout-desktop' : 'layout-mobile'}`} style={{ '--rscode-accent': settings.accentColor } as CSSProperties}>
      <header className="topbar">
        <button type="button" className="icon-button hamburger" aria-label="Buka menu" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)}>
          <Icon name="menu" />
        </button>
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">&lt;/&gt;</span>
          <span className="brand-text">
            <strong>RScode</strong>
            <small>{project.name}</small>
          </span>
        </div>
        <span className="save-status" role="status" title={status}>
          <span className="save-dot" aria-hidden="true" />
          <span className="save-label">{status.startsWith('Autosave') ? status : 'Tersimpan'}</span>
        </span>
        <button type="button" className="icon-button" aria-label="Perintah" title="Perintah (Ctrl+K)" onClick={() => { setPaletteQuery(''); setPaletteOpen(true); }}>
          <Icon name="command" />
        </button>
        <button type="button" className="icon-button" aria-label={desktopMode ? 'Mode ponsel' : 'Mode desktop'} title={desktopMode ? 'Mode ponsel' : 'Mode desktop'} onClick={toggleLayout}>
          <Icon name={desktopMode ? 'phone' : 'monitor'} />
        </button>
      </header>

      {drawerOpen && (
        <div className="drawer-backdrop" role="presentation" onClick={() => setDrawerOpen(false)}>
          <aside className="drawer" role="dialog" aria-label="Menu utama" onClick={(event) => event.stopPropagation()}>
            <div className="drawer-head">
              <span className="brand-mark" aria-hidden="true">&lt;/&gt;</span>
              <span className="brand-text"><strong>RScode</strong><small>{project.name}</small></span>
              <button type="button" className="icon-button" aria-label="Tutup menu" onClick={() => setDrawerOpen(false)}>
                <Icon name="close" />
              </button>
            </div>
            <nav className="drawer-nav">
              {([
                ['Utama', [
                  ['files', 'files', 'Files'], ['editor', 'editor', 'Editor'], ['preview', 'preview', 'Preview'],
                  ['terminal', 'terminal', 'Terminal'], ['ai', 'ai', 'Asisten AI'],
                ]],
                ['Kode', [
                  ['search', 'search', 'Cari & Ganti'], ['git', 'git', 'Git Lokal'],
                  ['templates', 'template', 'Template'], ['diagnostics', 'diagnostics', 'Diagnostics'],
                  ['visual', 'visual', 'Visual Builder'],
                ]],
                ['Alat', [
                  ['api', 'api', 'API Studio'], ['database', 'database', 'Database'],
                  ['plugins', 'plugin', 'Plugin'], ['security', 'security', 'Keamanan & Performa'],
                ]],
                ['Cloud', [
                  ['cloud', 'cloud', 'Cloud & Remote Build'], ['ecosystem', 'store', 'Marketplace & Kolaborasi'],
                ]],
              ] as Array<[string, Array<[Panel, string, string]>]>).map(([group, items]) => (
                <div key={group} className="drawer-group">
                  <h3 className="menu-group-title">{group}</h3>
                  {items.map(([target, iconName, title]) => (
                    <button key={target} type="button" className={`drawer-item ${panel === target ? 'active' : ''}`} onClick={() => goPanel(target)}>
                      <span className="menu-icon"><Icon name={iconName} /></span>
                      <span className="grow">{title}</span>
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <div className="drawer-foot">
              <button type="button" className="drawer-item" onClick={toggleLayout}>
                <span className="menu-icon"><Icon name={desktopMode ? 'phone' : 'monitor'} /></span>
                <span className="grow">{desktopMode ? 'Mode Ponsel' : 'Mode Desktop'}</span>
              </button>
              <button type="button" className={`drawer-item ${panel === 'settings' ? 'active' : ''}`} onClick={() => goPanel('settings')}>
                <span className="menu-icon"><Icon name="settings" /></span>
                <span className="grow">Pengaturan</span>
              </button>
              <p className="muted small drawer-version">RScode 0.1.0</p>
            </div>
          </aside>
        </div>
      )}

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
          <p className="muted small">Tersimpan otomatis di perangkat ini.</p>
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
              files={project.files}
              activePath={activePath}
              onApplyFiles={applyAiFiles}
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
Version control lokal di perangkat ini.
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
              <label>Tampilan
                <select value={settings.layoutMode} onChange={(event) => updateSettings({ layoutMode: event.target.value as Settings['layoutMode'] })}>
                  <option value="auto">Otomatis</option>
                  <option value="mobile">Ponsel</option>
                  <option value="desktop">Desktop</option>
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
              <p className="muted small">Tersimpan di perangkat ini.</p>
              <h3>Tentang RScode</h3>
              <p className="small">RScode — Your Phone Is Your Development Machine.</p>
              <p className="muted small">
                Tema marketplace aktif: {settings.marketplaceThemeId || '(default)'} · aksen {settings.accentColor}.
                Ganti lewat panel Marketplace &amp; Kolaborasi.
              </p>
              <label>URL Privacy Policy (https publik)
                <input
                  value={privacyDraft ?? settings.privacyPolicyUrl}
                  onChange={(event) => setPrivacyDraft(event.target.value)}
                  placeholder="https://domainmu.example/rscode/privacy"
                  autoComplete="off"
                />
              </label>
              {(() => {
                const check = checkPrivacyPolicyUrl(privacyDraft ?? settings.privacyPolicyUrl);
                return check.status === 'valid' ? (
                  <p className="small">Privacy policy: <a href={check.url} target="_blank" rel="noreferrer">{check.url}</a></p>
                ) : (
                  <p className="notice small" role="alert">{check.warning}</p>
                );
              })()}
              <div className="row wrap">
                <button type="button" className="secondary" onClick={() => {
                  const check = checkPrivacyPolicyUrl(privacyDraft ?? settings.privacyPolicyUrl);
                  if (check.status === 'invalid') { setStatus(check.warning); return; }
                  updateSettings({ privacyPolicyUrl: check.status === 'valid' ? check.url : '' });
                  setPrivacyDraft(null);
                  setStatus(check.status === 'valid' ? 'URL privacy policy disimpan.' : 'URL privacy policy dikosongkan.');
                }}>Simpan URL Privacy Policy</button>
              </div>
              <p className="muted small">Tautan ini ditampilkan untuk keperluan rilis aplikasi.</p>
            </section>
          )}
          {panel === 'diagnostics' && <DiagnosticsPanel {...advancedProps} />}
          {panel === 'visual' && <VisualPanel {...advancedProps} />}
          {panel === 'api' && <ApiStudioPanel {...advancedProps} />}
          {panel === 'database' && <DatabasePanel {...advancedProps} />}
          {panel === 'plugins' && <PluginsPanel {...advancedProps} />}
          {panel === 'security' && <SecurityPanel {...advancedProps} />}
          {panel === 'cloud' && (
            <CloudPanel
              project={project}
              settings={settings}
              git={git}
              onRestoreSnapshot={restoreSnapshot}
              onApplyFiles={applyAiFiles}
              notify={setStatus}
            />
          )}
          {panel === 'ecosystem' && (
            <EcosystemPanel
              project={project}
              activePath={activePath}
              settings={settings}
              onApplyFiles={applyAiFiles}
              onUpdateSettings={updateSettings}
              onOpenFile={openFile}
              notify={setStatus}
            />
          )}
          {(panel === 'tools' || !sidePanels.includes(panel)) && (
            <section className="panel menu-panel" aria-label="Menu">
              <h2 className="menu-title">Menu</h2>
              {([
                ['Kode', [
                  ['search', 'search', 'Cari & Ganti', 'Di semua file proyek'],
                  ['git', 'git', 'Git Lokal', 'Commit dan branch'],
                  ['templates', 'template', 'Template', 'Mulai proyek baru'],
                  ['diagnostics', 'diagnostics', 'Diagnostics', 'Masalah dan simbol kode'],
                  ['visual', 'visual', 'Visual Builder', 'Susun halaman secara visual'],
                ]],
                ['Alat', [
                  ['api', 'api', 'API Studio', 'Kirim request HTTP'],
                  ['database', 'database', 'Database', 'Tabel dan query lokal'],
                  ['plugins', 'plugin', 'Plugin', 'Tambahan terisolasi'],
                  ['security', 'security', 'Keamanan & Performa', 'Pindai secret dan ukuran'],
                ]],
                ['Cloud', [
                  ['cloud', 'cloud', 'Cloud & Remote Build', 'Build dan backup GitHub'],
                  ['ecosystem', 'store', 'Marketplace & Kolaborasi', 'Tema, ekstensi, berbagi'],
                ]],
                ['Lainnya', [
                  ['settings', 'settings', 'Pengaturan', 'Tema dan editor'],
                ]],
              ] as Array<[string, Array<[Panel, string, string, string]>]>).map(([group, items]) => (
                <div key={group} className="menu-group">
                  <h3 className="menu-group-title">{group}</h3>
                  <ul className="menu-list">
                    {items.map(([target, iconName, title, subtitle]) => (
                      <li key={target}>
                        <button type="button" className="menu-item" onClick={() => setPanel(target)}>
                          <span className="menu-icon"><Icon name={iconName} /></span>
                          <span className="menu-text"><strong>{title}</strong><small>{subtitle}</small></span>
                          <span className="menu-chevron" aria-hidden="true">›</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}
        </section>
      </main>

      <footer className="status-bar" aria-label="Status">
        <span>{project.name}</span>
        <span className="grow">{activePath ?? 'Tidak ada file terbuka'}</span>
        <span>{desktopMode ? 'Desktop' : 'Ponsel'}</span>
        <span role="status">{status}</span>
      </footer>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        {([
          ['files', 'files', 'Files'],
          ['editor', 'editor', 'Editor'],
          ['preview', 'preview', 'Preview'],
          ['terminal', 'terminal', 'Terminal'],
          ['ai', 'ai', 'AI'],
          ['tools', 'more', 'Menu'],
        ] as Array<[Panel, string, string]>).map(([value, iconName, label]) => {
          const active = panel === value || (value === 'tools' && !['files', 'editor', 'preview', 'terminal', 'ai'].includes(panel));
          return (
            <button key={value} type="button" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined} onClick={() => setPanel(value)}>
              <Icon name={iconName} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
