/**
 * Plugin system basics (Phase 4): manifest validation, a local catalog,
 * install/enable/disable/remove, and sandboxed execution.
 *
 * Honest scope: plugins run as JavaScript inside an
 * `<iframe sandbox="allow-scripts" srcdoc=...>` WITHOUT allow-same-origin,
 * so they get an opaque origin and cannot touch the app DOM, localStorage,
 * or the project files directly. The only bridge is postMessage, and the
 * host only honors methods covered by the permissions the user granted at
 * install time (allowlist: read-file-names, notify). This is not a
 * WebAssembly plugin runtime and there is no marketplace/signing yet.
 * Iframe behavior on a real Android device is BELUM DITES.
 */

export const PLUGIN_PERMISSIONS = ['read-file-names', 'notify'] as const;
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  permissions: PluginPermission[];
}

export interface CatalogPlugin {
  manifest: PluginManifest;
  /** JavaScript source executed inside the sandboxed iframe. */
  code: string;
}

export interface InstalledPlugin {
  manifest: PluginManifest;
  code: string;
  enabled: boolean;
  installedAt: string;
}

export type PluginStore = Record<string, InstalledPlugin>;

export type PluginResult<T> = { ok: true; value: T } | { ok: false; error: string };

const PLUGIN_ID = /^[a-z][a-z0-9-]{2,63}$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?$/;
export const MAX_PLUGIN_CODE_CHARS = 100_000;

export function validateManifest(value: unknown): PluginResult<PluginManifest> {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Manifest plugin harus berupa objek.' };
  const candidate = value as Partial<PluginManifest>;
  if (typeof candidate.id !== 'string' || !PLUGIN_ID.test(candidate.id)) {
    return { ok: false, error: `ID plugin tidak valid (huruf kecil, angka, strip; 3-64 karakter): ${String(candidate.id)}` };
  }
  if (typeof candidate.name !== 'string' || !candidate.name.trim() || candidate.name.length > 80) {
    return { ok: false, error: 'Nama plugin wajib diisi (maks 80 karakter).' };
  }
  if (typeof candidate.version !== 'string' || !VERSION.test(candidate.version)) {
    return { ok: false, error: `Versi plugin harus semver sederhana (cth 1.0.0): ${String(candidate.version)}` };
  }
  if (candidate.description !== undefined && (typeof candidate.description !== 'string' || candidate.description.length > 500)) {
    return { ok: false, error: 'Deskripsi plugin tidak valid (maks 500 karakter).' };
  }
  if (!Array.isArray(candidate.permissions)) {
    return { ok: false, error: 'permissions harus berupa array.' };
  }
  const permissions: PluginPermission[] = [];
  for (const permission of candidate.permissions) {
    if (!PLUGIN_PERMISSIONS.includes(permission as PluginPermission)) {
      return {
        ok: false,
        error: `Izin tidak dikenal/ditolak: ${String(permission)}. Allowlist: ${PLUGIN_PERMISSIONS.join(', ')}.`,
      };
    }
    if (!permissions.includes(permission as PluginPermission)) permissions.push(permission as PluginPermission);
  }
  return {
    ok: true,
    value: {
      id: candidate.id,
      name: candidate.name.trim(),
      version: candidate.version,
      description: (candidate.description ?? '').trim(),
      permissions,
    },
  };
}

export function validateCatalogPlugin(value: unknown): PluginResult<CatalogPlugin> {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Entri katalog harus berupa objek.' };
  const candidate = value as Partial<CatalogPlugin>;
  const manifest = validateManifest(candidate.manifest);
  if (!manifest.ok) return manifest;
  if (typeof candidate.code !== 'string' || !candidate.code.trim()) {
    return { ok: false, error: `Plugin ${manifest.value.id} tidak punya kode.` };
  }
  if (candidate.code.length > MAX_PLUGIN_CODE_CHARS) {
    return { ok: false, error: `Kode plugin ${manifest.value.id} melebihi ${MAX_PLUGIN_CODE_CHARS} karakter.` };
  }
  return { ok: true, value: { manifest: manifest.value, code: candidate.code } };
}

/** Parse a local catalog JSON (array of {manifest, code}). */
export function parseCatalog(input: string | unknown): PluginResult<CatalogPlugin[]> {
  let parsed: unknown = input;
  if (typeof input === 'string') {
    try {
      parsed = JSON.parse(input) as unknown;
    } catch (caught) {
      return { ok: false, error: `Katalog JSON tidak valid: ${caught instanceof Error ? caught.message : String(caught)}` };
    }
  }
  if (!Array.isArray(parsed)) return { ok: false, error: 'Katalog harus berupa array plugin.' };
  if (parsed.length > 100) return { ok: false, error: 'Katalog maksimal 100 plugin.' };
  const plugins: CatalogPlugin[] = [];
  const ids = new Set<string>();
  for (const entry of parsed) {
    const validated = validateCatalogPlugin(entry);
    if (!validated.ok) return validated;
    if (ids.has(validated.value.manifest.id)) {
      return { ok: false, error: `ID plugin duplikat di katalog: ${validated.value.manifest.id}` };
    }
    ids.add(validated.value.manifest.id);
    plugins.push(validated.value);
  }
  return { ok: true, value: plugins };
}

/** Bundled local catalog. No network marketplace yet (Phase 6). */
export const LOCAL_CATALOG: CatalogPlugin[] = [
  {
    manifest: {
      id: 'daftar-file',
      name: 'Daftar File Proyek',
      version: '1.0.0',
      description: 'Meminta nama file proyek lewat bridge (izin read-file-names) dan menampilkannya.',
      permissions: ['read-file-names'],
    },
    code: [
      "document.body.innerHTML = '<p>Meminta daftar file…</p>';",
      "rscode.request('getFileNames').then((names) => {",
      "  document.body.innerHTML = '<h3>File proyek (' + names.length + ')</h3>' +",
      "    '<ul>' + names.map((n) => '<li></li>').join('') + '</ul>';",
      "  document.querySelectorAll('li').forEach((li, i) => { li.textContent = names[i]; });",
      "}).catch((err) => { document.body.textContent = 'Ditolak: ' + err.message; });",
    ].join('\n'),
  },
  {
    manifest: {
      id: 'sapa-pengguna',
      name: 'Sapa Pengguna',
      version: '1.0.0',
      description: 'Mengirim notifikasi ke aplikasi RScode (izin notify).',
      permissions: ['notify'],
    },
    code: [
      "document.body.innerHTML = '<button id=\"b\">Kirim notifikasi</button>';",
      "document.getElementById('b').addEventListener('click', () => {",
      "  rscode.request('notify', { message: 'Halo dari plugin Sapa Pengguna!' })",
      "    .catch((err) => { document.body.textContent = 'Ditolak: ' + err.message; });",
      '});',
    ].join('\n'),
  },
];

export function installPlugin(store: PluginStore, plugin: CatalogPlugin, now: Date = new Date()): PluginResult<PluginStore> {
  const validated = validateCatalogPlugin(plugin);
  if (!validated.ok) return validated;
  const { manifest, code } = validated.value;
  return {
    ok: true,
    value: {
      ...store,
      [manifest.id]: { manifest, code, enabled: true, installedAt: now.toISOString() },
    },
  };
}

export function setPluginEnabled(store: PluginStore, id: string, enabled: boolean): PluginResult<PluginStore> {
  const existing = store[id];
  if (!existing) return { ok: false, error: `Plugin tidak terpasang: ${id}` };
  return { ok: true, value: { ...store, [id]: { ...existing, enabled } } };
}

export function removePlugin(store: PluginStore, id: string): PluginResult<PluginStore> {
  if (!store[id]) return { ok: false, error: `Plugin tidak terpasang: ${id}` };
  const next = { ...store };
  delete next[id];
  return { ok: true, value: next };
}

export function isValidPluginStore(value: unknown): value is PluginStore {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') return false;
    const installed = entry as Partial<InstalledPlugin>;
    const manifest = validateManifest(installed.manifest);
    if (!manifest.ok || manifest.value.id !== id) return false;
    if (typeof installed.code !== 'string' || installed.code.length > MAX_PLUGIN_CODE_CHARS) return false;
    if (typeof installed.enabled !== 'boolean' || typeof installed.installedAt !== 'string') return false;
  }
  return true;
}

export const PLUGINS_KEY = 'rscode.plugins.v1';

export function loadPluginStore(storage: { getItem(key: string): string | null } | null | undefined): PluginStore {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PLUGINS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return isValidPluginStore(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Build the iframe srcdoc for a plugin. The bridge exposes
 * `rscode.request(method, params)` returning a Promise; the host answers
 * via postMessage. Plugin code cannot break out of the script tag because
 * `</script` sequences are escaped.
 */
export function buildPluginSrcdoc(plugin: InstalledPlugin): string {
  const safeCode = plugin.code.replace(/<\/script/gi, '<\\/script');
  const bridge = [
    'window.rscode = (() => {',
    '  let seq = 0;',
    '  const pending = new Map();',
    "  window.addEventListener('message', (event) => {",
    '    const data = event.data;',
    "    if (!data || data.type !== 'rscode-plugin-response') return;",
    '    const entry = pending.get(data.id);',
    '    if (!entry) return;',
    '    pending.delete(data.id);',
    '    if (data.ok) entry.resolve(data.value);',
    '    else entry.reject(new Error(data.error || "Permintaan ditolak host."));',
    '  });',
    '  return {',
    '    request(method, params) {',
    '      return new Promise((resolve, reject) => {',
    '        const id = ++seq;',
    '        pending.set(id, { resolve, reject });',
    "        parent.postMessage({ type: 'rscode-plugin-request', id, method, params: params || {} }, '*');",
    '      });',
    '    },',
    '  };',
    '})();',
  ].join('\n');
  return [
    '<!doctype html>',
    '<html><head><meta charset="UTF-8" />',
    '<style>body{font-family:system-ui,sans-serif;margin:1rem;color:#111}</style>',
    '</head><body>',
    `<script>${bridge}</script>`,
    `<script>${safeCode}</script>`,
    '</body></html>',
  ].join('\n');
}

export interface PluginRequest {
  type: 'rscode-plugin-request';
  id: number;
  method: string;
  params?: Record<string, unknown>;
}

export type PluginBridgeResult =
  | { ok: true; response: { type: 'rscode-plugin-response'; id: number; ok: true; value: unknown }; notifyMessage?: string }
  | { ok: false; response?: { type: 'rscode-plugin-response'; id: number; ok: false; error: string }; error: string };

const METHOD_PERMISSION: Record<string, PluginPermission> = {
  getFileNames: 'read-file-names',
  notify: 'notify',
};

/**
 * Host-side bridge check (pure, unit-tested). The UI must additionally
 * verify `event.source === iframe.contentWindow` before calling this —
 * a sandboxed iframe has an opaque origin ("null"), so origin comparison
 * alone is meaningless; source identity + permission allowlist is the gate.
 */
export function handlePluginMessage(input: {
  data: unknown;
  sourceVerified: boolean;
  grantedPermissions: PluginPermission[];
  fileNames: string[];
}): PluginBridgeResult {
  if (!input.sourceVerified) {
    return { ok: false, error: 'Sumber pesan bukan iframe plugin yang aktif; diabaikan.' };
  }
  const data = input.data as Partial<PluginRequest> | null;
  if (!data || typeof data !== 'object' || data.type !== 'rscode-plugin-request'
    || typeof data.id !== 'number' || typeof data.method !== 'string') {
    return { ok: false, error: 'Format pesan plugin tidak valid; diabaikan.' };
  }
  const deny = (error: string): PluginBridgeResult => ({
    ok: false,
    error,
    response: { type: 'rscode-plugin-response', id: data.id as number, ok: false, error },
  });
  const required = METHOD_PERMISSION[data.method];
  if (!required) return deny(`Method bridge tidak dikenal: ${data.method}`);
  if (!input.grantedPermissions.includes(required)) {
    return deny(`Plugin tidak punya izin "${required}" untuk method ${data.method}.`);
  }
  if (data.method === 'getFileNames') {
    return {
      ok: true,
      response: { type: 'rscode-plugin-response', id: data.id, ok: true, value: [...input.fileNames] },
    };
  }
  // notify
  const rawMessage = data.params && typeof data.params === 'object'
    ? (data.params as Record<string, unknown>).message
    : undefined;
  if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
    return deny('notify membutuhkan params.message berupa teks tidak kosong.');
  }
  const message = rawMessage.trim().slice(0, 300);
  return {
    ok: true,
    notifyMessage: message,
    response: { type: 'rscode-plugin-response', id: data.id, ok: true, value: true },
  };
}
