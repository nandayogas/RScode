/**
 * Project templates (Phase 2). Original starter content written for RScode.
 * Applying a template never overwrites existing files silently: it either
 * creates a fresh project or adds files under a new folder prefix and fails
 * on any collision.
 */
import { createFile, normalizePath, type FsResult, type ProjectState } from './fs';

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  files: Record<string, string>;
}

export const TEMPLATES: ProjectTemplate[] = [
  {
    id: 'blank-web',
    name: 'Web Kosong',
    description: 'Halaman HTML + CSS + JS minimal siap edit dan preview.',
    files: {
      'index.html': '<!doctype html>\n<html lang="id">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>Proyek Web</title>\n  <link rel="stylesheet" href="style.css" />\n</head>\n<body>\n  <h1>Halo dunia</h1>\n  <script src="main.js"></script>\n</body>\n</html>\n',
      'style.css': 'body { font-family: system-ui, sans-serif; margin: 2rem; }\n',
      'main.js': "console.log('Halo dari RScode');\n",
      'README.md': '# Proyek Web\n\nDibuat dari template Web Kosong RScode.\n',
    },
  },
  {
    id: 'todo-app',
    name: 'Aplikasi Todo',
    description: 'Todo list vanilla JS dengan tambah/hapus/selesai, tersimpan di localStorage browser preview.',
    files: {
      'index.html': '<!doctype html>\n<html lang="id">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1" />\n  <title>Todo RScode</title>\n  <link rel="stylesheet" href="style.css" />\n</head>\n<body>\n  <main>\n    <h1>Todo</h1>\n    <form id="form"><input id="input" placeholder="Tugas baru" /><button>Tambah</button></form>\n    <ul id="list"></ul>\n  </main>\n  <script src="main.js"></script>\n</body>\n</html>\n',
      'style.css': 'body { font-family: system-ui, sans-serif; margin: 2rem; }\nli.done { text-decoration: line-through; opacity: .6; }\n',
      'main.js': [
        "const KEY = 'rscode-todo';",
        'let items = [];',
        "try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { items = []; }",
        "const list = document.querySelector('#list');",
        'function render() {',
        "  list.innerHTML = '';",
        '  items.forEach((item, index) => {',
        "    const li = document.createElement('li');",
        "    li.textContent = item.text;",
        "    if (item.done) li.className = 'done';",
        "    li.addEventListener('click', () => { items[index].done = !items[index].done; save(); });",
        '    list.appendChild(li);',
        '  });',
        '}',
        'function save() { localStorage.setItem(KEY, JSON.stringify(items)); render(); }',
        "document.querySelector('#form').addEventListener('submit', (event) => {",
        '  event.preventDefault();',
        "  const input = document.querySelector('#input');",
        '  const text = input.value.trim();',
        '  if (!text) return;',
        '  items.push({ text, done: false });',
        "  input.value = '';",
        '  save();',
        '});',
        'render();',
        '',
      ].join('\n'),
      'README.md': '# Aplikasi Todo\n\nKlik item untuk menandai selesai. Data tersimpan di localStorage browser/preview.\n',
    },
  },
  {
    id: 'markdown-notes',
    name: 'Catatan Markdown',
    description: 'Struktur catatan Markdown: inbox, jurnal, dan referensi.',
    files: {
      'README.md': '# Catatan\n\n- `inbox.md` — tangkap ide cepat\n- `jurnal/` — catatan harian\n- `referensi.md` — tautan dan ringkasan\n',
      'inbox.md': '# Inbox\n\n- [ ] Tulis ide pertama di sini\n',
      'jurnal/mulai.md': '# Jurnal\n\nHari ini saya mulai mencatat dengan RScode.\n',
      'referensi.md': '# Referensi\n\n| Topik | Tautan | Catatan |\n| --- | --- | --- |\n| Contoh | https://example.com | Ganti dengan referensi sendiri |\n',
    },
  },
];

export function getTemplate(id: string): ProjectTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

function foldersFor(files: Record<string, string>): string[] {
  const folders = new Set<string>();
  for (const path of Object.keys(files)) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i += 1) folders.add(parts.slice(0, i).join('/'));
  }
  return [...folders].sort((a, b) => a.localeCompare(b));
}

/** Create a brand-new project from a template. Returns null for an unknown template id. */
export function createProjectFromTemplate(id: string, projectName?: string): ProjectState | null {
  const template = getTemplate(id);
  if (!template) return null;
  const name = projectName?.trim() || template.id;
  return { name, files: { ...template.files }, folders: foldersFor(template.files) };
}

/**
 * Add a template's files into an existing project under `prefix` folder.
 * Fails (without changing anything) if the prefix is invalid or any target
 * path already exists — current files are never overwritten silently.
 */
export function applyTemplateToProject(state: ProjectState, id: string, prefix: string): FsResult {
  const template = getTemplate(id);
  if (!template) return { ok: false, error: `Template tidak ditemukan: ${id}` };
  const cleanPrefix = normalizePath(prefix);
  if (!cleanPrefix) return { ok: false, error: 'Nama folder tujuan tidak valid.' };
  let next = state;
  for (const [path, content] of Object.entries(template.files)) {
    const result = createFile(next, `${cleanPrefix}/${path}`, content);
    if (!result.ok) return { ok: false, error: `Tidak jadi menambahkan template: ${result.error}` };
    next = result.state;
  }
  return { ok: true, state: next };
}
