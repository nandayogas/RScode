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

type Panel = 'files' | 'editor' | 'preview' | 'terminal' | 'ai';
const STORAGE_KEY = 'rscode.project.v1';
const RECOVERY_KEY = 'rscode.recovery.v1';

interface Persisted {
  project: ProjectState;
  openTabs: string[];
  activePath: string | null;
  savedAt: string;
}

function loadPersisted(): Persisted {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(RECOVERY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Persisted>;
      if (isValidProjectState(parsed.project)) {
        const project = parsed.project;
        const openTabs = Array.isArray(parsed.openTabs)
          ? parsed.openTabs.filter((path): path is string => typeof path === 'string' && project.files[path] !== undefined)
          : [];
        const activePath = typeof parsed.activePath === 'string' && project.files[parsed.activePath] !== undefined
          ? parsed.activePath
          : openTabs[0] ?? null;
        return { project, openTabs, activePath, savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '' };
      }
    }
  } catch {
    // Corrupt local data falls back to the sample project instead of crashing the IDE.
  }
  const project = defaultProject();
  return { project, openTabs: ['index.html'], activePath: 'index.html', savedAt: '' };
}

export default function App() {
  const initial = useMemo(loadPersisted, []);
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

  useEffect(() => {
    const payload: Persisted = { project, openTabs, activePath, savedAt: new Date().toISOString() };
    const timer = window.setTimeout(() => {
      try {
        const serialized = JSON.stringify(payload);
        localStorage.setItem(STORAGE_KEY, serialized);
        localStorage.setItem(RECOVERY_KEY, serialized);
        setStatus(`Autosave ${new Date(payload.savedAt).toLocaleTimeString('id-ID')}`);
      } catch {
        setStatus('Autosave gagal: penyimpanan lokal penuh/tidak tersedia');
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activePath, openTabs, project]);

  const tree = useMemo(() => listTree(project), [project]);
  const previewDocument = useMemo(() => buildPreviewDocument(project), [project]);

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

  async function importProject(file: File) {
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!isValidProjectState(parsed)) throw new Error('Format proyek tidak valid.');
      setProject(parsed);
      const first = Object.keys(parsed.files).sort()[0] ?? null;
      setOpenTabs(first ? [first] : []);
      setActivePath(first);
      setStatus(`Proyek diimpor: ${parsed.name}`);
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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <strong>RScode</strong>
          <span>Your Phone Is Your Development Machine</span>
        </div>
        <span className="status" role="status">{status}</span>
      </header>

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
          <p className="muted small">Filesystem virtual tersimpan di localStorage perangkat ini. Phase 1 belum mengakses storage Android asli.</p>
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
            <CodeEditor path={activePath} value={project.files[activePath]} onChange={(path, value) => {
              const result = writeFile(project, path, value);
              if (result.ok) setProject(result.state);
            }} />
          ) : (
            <div className="empty"><h2>Belum ada file terbuka</h2><p>Buka file dari explorer atau buat file baru.</p></div>
          )}
        </section>

        <section className={`side-panel panel-section ${['preview', 'terminal', 'ai'].includes(panel) ? 'mobile-visible' : ''}`}>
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
          {!['preview', 'terminal', 'ai'].includes(panel) && (
            <section className="panel desktop-hint">
              <h2>Phase 1 Foundation</h2>
              <p>Editor, filesystem virtual, preview HTML/CSS/JS, terminal virtual, dan AI provider panel sudah berfungsi di frontend ini.</p>
              <p className="muted">Rust core + Tauri Android adalah scaffold terpisah dan belum dites build APK di lingkungan ini.</p>
              <div className="row wrap">
                <button type="button" onClick={() => setPanel('preview')}>Buka Preview</button>
                <button type="button" className="secondary" onClick={() => setPanel('terminal')}>Terminal</button>
                <button type="button" className="secondary" onClick={() => setPanel('ai')}>AI</button>
              </div>
            </section>
          )}
        </section>
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        {([['files', 'Files'], ['editor', 'Editor'], ['preview', 'Preview'], ['terminal', 'Terminal'], ['ai', 'AI']] as Array<[Panel, string]>).map(([value, label]) => (
          <button key={value} type="button" className={panel === value ? 'active' : ''} onClick={() => setPanel(value)}>{label}</button>
        ))}
      </nav>
    </div>
  );
}
