export interface ProjectState {
  name: string;
  files: Record<string, string>;
  folders: string[];
}

export type FsResult = { ok: true; state: ProjectState } | { ok: false; error: string };

const FORBIDDEN_SEGMENT = /[\u0000-\u001f<>:"|?*\\]/;

export function validateSegment(segment: string): string | null {
  const value = segment.trim();
  if (!value) return 'Nama tidak boleh kosong.';
  if (value === '.' || value === '..') return 'Nama "." dan ".." tidak diizinkan.';
  if (FORBIDDEN_SEGMENT.test(value)) return 'Nama mengandung karakter terlarang.';
  if (value.endsWith('.') || value.endsWith(' ')) return 'Nama tidak boleh diakhiri titik atau spasi.';
  return null;
}

/** Normalize a project-relative POSIX path. Returns null for traversal/absolute/invalid paths. */
export function normalizePath(input: string): string | null {
  const raw = input.trim().replace(/\\/g, '/');
  if (!raw || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return null;
  const parts: string[] = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return null;
    if (validateSegment(part)) return null;
    parts.push(part.trim());
  }
  return parts.length ? parts.join('/') : null;
}

export function parentPath(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

export function baseName(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? path : path.slice(index + 1);
}

function clone(state: ProjectState): ProjectState {
  return { name: state.name, files: { ...state.files }, folders: [...state.folders] };
}

function ensureParentFolders(state: ProjectState, path: string): void {
  const parent = parentPath(path);
  if (!parent) return;
  const parts = parent.split('/');
  for (let i = 1; i <= parts.length; i += 1) {
    const folder = parts.slice(0, i).join('/');
    if (!state.folders.includes(folder)) state.folders.push(folder);
  }
  state.folders.sort((a, b) => a.localeCompare(b));
}

function exists(state: ProjectState, path: string): boolean {
  return Object.prototype.hasOwnProperty.call(state.files, path) || state.folders.includes(path);
}

export function createFile(state: ProjectState, inputPath: string, content = ''): FsResult {
  const path = normalizePath(inputPath);
  if (!path) return { ok: false, error: 'Path file tidak valid.' };
  if (exists(state, path)) return { ok: false, error: `Sudah ada: ${path}` };
  const next = clone(state);
  ensureParentFolders(next, path);
  next.files[path] = content;
  return { ok: true, state: next };
}

export function createFolder(state: ProjectState, inputPath: string): FsResult {
  const path = normalizePath(inputPath);
  if (!path) return { ok: false, error: 'Path folder tidak valid.' };
  if (exists(state, path)) return { ok: false, error: `Sudah ada: ${path}` };
  const next = clone(state);
  ensureParentFolders(next, path);
  next.folders.push(path);
  next.folders.sort((a, b) => a.localeCompare(b));
  return { ok: true, state: next };
}

export function writeFile(state: ProjectState, inputPath: string, content: string): FsResult {
  const path = normalizePath(inputPath);
  if (!path || !Object.prototype.hasOwnProperty.call(state.files, path)) {
    return { ok: false, error: 'File tidak ditemukan.' };
  }
  const next = clone(state);
  next.files[path] = content;
  return { ok: true, state: next };
}

export function renameEntry(state: ProjectState, inputFrom: string, inputTo: string): FsResult {
  const from = normalizePath(inputFrom);
  const to = normalizePath(inputTo);
  if (!from || !to) return { ok: false, error: 'Path lama/baru tidak valid.' };
  if (from === to) return { ok: true, state: clone(state) };
  if (!exists(state, from)) return { ok: false, error: `Tidak ditemukan: ${from}` };
  if (exists(state, to)) return { ok: false, error: `Tujuan sudah ada: ${to}` };
  if (state.folders.includes(from) && (to === from || to.startsWith(`${from}/`))) {
    return { ok: false, error: 'Folder tidak bisa dipindah ke dalam dirinya sendiri.' };
  }
  const next = clone(state);
  ensureParentFolders(next, to);
  next.folders = next.folders.map((folder) =>
    folder === from ? to : folder.startsWith(`${from}/`) ? `${to}${folder.slice(from.length)}` : folder,
  );
  const renamedFiles: Record<string, string> = {};
  for (const [path, content] of Object.entries(next.files)) {
    const renamed = path === from ? to : path.startsWith(`${from}/`) ? `${to}${path.slice(from.length)}` : path;
    renamedFiles[renamed] = content;
  }
  next.files = renamedFiles;
  next.folders.sort((a, b) => a.localeCompare(b));
  return { ok: true, state: next };
}

export function deleteEntry(state: ProjectState, inputPath: string): FsResult {
  const path = normalizePath(inputPath);
  if (!path || !exists(state, path)) return { ok: false, error: 'Entri tidak ditemukan.' };
  const next = clone(state);
  next.folders = next.folders.filter((folder) => folder !== path && !folder.startsWith(`${path}/`));
  for (const filePath of Object.keys(next.files)) {
    if (filePath === path || filePath.startsWith(`${path}/`)) delete next.files[filePath];
  }
  return { ok: true, state: next };
}

export interface TreeEntry {
  path: string;
  name: string;
  type: 'file' | 'folder';
  depth: number;
}

export function listTree(state: ProjectState): TreeEntry[] {
  const entries: TreeEntry[] = [
    ...state.folders.map((path) => ({ path, name: baseName(path), type: 'folder' as const, depth: path.split('/').length - 1 })),
    ...Object.keys(state.files).map((path) => ({ path, name: baseName(path), type: 'file' as const, depth: path.split('/').length - 1 })),
  ];
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

export function isValidProjectState(value: unknown): value is ProjectState {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<ProjectState>;
  if (typeof candidate.name !== 'string' || !candidate.name.trim()) return false;
  if (!candidate.files || typeof candidate.files !== 'object' || Array.isArray(candidate.files)) return false;
  if (!Array.isArray(candidate.folders)) return false;
  for (const [path, content] of Object.entries(candidate.files)) {
    if (normalizePath(path) !== path || typeof content !== 'string') return false;
  }
  for (const folder of candidate.folders) {
    if (typeof folder !== 'string' || normalizePath(folder) !== folder) return false;
    if (Object.prototype.hasOwnProperty.call(candidate.files, folder)) return false;
  }
  return true;
}

export function defaultProject(): ProjectState {
  return {
    name: 'proyek-pertama',
    folders: ['src'],
    files: {
      'index.html': '<!doctype html>\n<html lang="id">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>Halo RScode</title>\n  <link rel="stylesheet" href="src/style.css" />\n</head>\n<body>\n  <main>\n    <h1>Halo dari RScode</h1>\n    <p>Edit file ini, lalu buka tab Preview.</p>\n    <button id="tombol">Klik saya</button>\n    <p id="hasil"></p>\n  </main>\n  <script src="src/main.js"></script>\n</body>\n</html>\n',
      'src/style.css': 'body { font-family: system-ui, sans-serif; margin: 2rem; background: #0b1020; color: #f8fafc; }\nbutton { padding: .75rem 1rem; border-radius: .75rem; border: 0; }\n',
      'src/main.js': "let hitung = 0;\ndocument.querySelector('#tombol')?.addEventListener('click', () => {\n  hitung += 1;\n  document.querySelector('#hasil').textContent = `Diklik ${hitung} kali`;\n});\n",
      'README.md': '# Proyek pertama\n\nDibuat dengan RScode Phase 1.\n',
    },
  };
}
