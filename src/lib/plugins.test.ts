import { describe, expect, it } from 'vitest';
import {
  LOCAL_CATALOG, buildPluginSrcdoc, handlePluginMessage, installPlugin, isValidPluginStore,
  loadPluginStore, parseCatalog, removePlugin, setPluginEnabled, validateManifest,
} from './plugins';

describe('plugins', () => {
  it('manifest valid dan katalog lokal lolos validasi', () => {
    expect(validateManifest({ id: 'plugin-saya', name: 'Saya', version: '1.2.3', permissions: ['notify'] }).ok).toBe(true);
    const catalog = parseCatalog(JSON.stringify(LOCAL_CATALOG));
    expect(catalog.ok).toBe(true);
    if (catalog.ok) expect(catalog.value.length).toBe(LOCAL_CATALOG.length);
  });

  it('manifest invalid: id, versi, izin di luar allowlist', () => {
    expect(validateManifest({ id: 'AB', name: 'x', version: '1.0.0', permissions: [] }).ok).toBe(false);
    expect(validateManifest({ id: 'plugin-x', name: 'x', version: 'v1', permissions: [] }).ok).toBe(false);
    const denied = validateManifest({ id: 'plugin-x', name: 'x', version: '1.0.0', permissions: ['read-files'] });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.error).toContain('read-files');
    expect(parseCatalog('{bukan json').ok).toBe(false);
    expect(parseCatalog('{"bukan":"array"}').ok).toBe(false);
  });

  it('install/enable/disable/remove', () => {
    const plugin = LOCAL_CATALOG[0];
    if (!plugin) throw new Error('katalog kosong');
    const installed = installPlugin({}, plugin);
    expect(installed.ok).toBe(true);
    if (!installed.ok) return;
    expect(installed.value[plugin.manifest.id]?.enabled).toBe(true);
    const disabled = setPluginEnabled(installed.value, plugin.manifest.id, false);
    expect(disabled.ok && disabled.value[plugin.manifest.id]?.enabled).toBe(false);
    expect(setPluginEnabled({}, 'tidak-ada', true).ok).toBe(false);
    const removed = removePlugin(installed.value, plugin.manifest.id);
    expect(removed.ok && Object.keys(removed.value)).toEqual([]);
    expect(removePlugin({}, 'tidak-ada').ok).toBe(false);
    expect(isValidPluginStore(installed.value)).toBe(true);
    expect(isValidPluginStore({ x: { manifest: null } })).toBe(false);
    expect(loadPluginStore({ getItem: () => '{rusak' })).toEqual({});
  });

  it('srcdoc: bridge ada, penutup script plugin di-escape', () => {
    const installed = installPlugin({}, {
      manifest: { id: 'plugin-jahat', name: 'Jahat', version: '1.0.0', description: '', permissions: [] },
      code: 'const x = "</script><script>alert(1)";',
    });
    expect(installed.ok).toBe(true);
    if (!installed.ok) return;
    const plugin = installed.value['plugin-jahat'];
    if (!plugin) throw new Error('tidak terpasang');
    const srcdoc = buildPluginSrcdoc(plugin);
    expect(srcdoc).toContain('rscode-plugin-request');
    expect(srcdoc).not.toContain('"</script><script>alert(1)"');
    expect(srcdoc).toContain('<\\/script>');
  });

  it('bridge: izin diberikan -> data; tanpa izin -> ditolak', () => {
    const allowed = handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 1, method: 'getFileNames' },
      sourceVerified: true,
      grantedPermissions: ['read-file-names'],
      fileNames: ['index.html', 'src/main.js'],
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) expect(allowed.response.value).toEqual(['index.html', 'src/main.js']);

    const denied = handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 2, method: 'getFileNames' },
      sourceVerified: true,
      grantedPermissions: ['notify'],
      fileNames: ['index.html'],
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.response?.error).toContain('read-file-names');
  });

  it('bridge: sumber tak terverifikasi, format rusak, method asing, notify', () => {
    const base = { grantedPermissions: ['notify'] as const, fileNames: [] as string[] };
    expect(handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 1, method: 'notify', params: { message: 'hai' } },
      sourceVerified: false,
      ...base,
      grantedPermissions: ['notify'],
    }).ok).toBe(false);
    expect(handlePluginMessage({ data: 'teks', sourceVerified: true, grantedPermissions: ['notify'], fileNames: [] }).ok).toBe(false);
    expect(handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 3, method: 'readFileContent' },
      sourceVerified: true, grantedPermissions: ['read-file-names', 'notify'], fileNames: [],
    }).ok).toBe(false);
    const notify = handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 4, method: 'notify', params: { message: '  Halo!  ' } },
      sourceVerified: true, grantedPermissions: ['notify'], fileNames: [],
    });
    expect(notify.ok && notify.notifyMessage).toBe('Halo!');
    expect(handlePluginMessage({
      data: { type: 'rscode-plugin-request', id: 5, method: 'notify', params: { message: '   ' } },
      sourceVerified: true, grantedPermissions: ['notify'], fileNames: [],
    }).ok).toBe(false);
  });
});
