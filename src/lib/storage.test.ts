import { describe, expect, it } from 'vitest';
import { defaultProject } from './fs';
import type { KeyValueStorage } from './settings';
import { LocalStorageProjectStorage, MemoryProjectStorage, parsePersistedProject, type PersistedProject } from './storage';

const sample: PersistedProject = {
  project: defaultProject(),
  openTabs: ['index.html', 'hantu.txt'],
  activePath: 'hantu.txt',
  savedAt: '2026-12-30T00:00:00.000Z',
};

function fakeStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('storage adapters', () => {
  it('memory adapter round-trips and normalises tabs (success)', async () => {
    const adapter = new MemoryProjectStorage();
    expect(await adapter.load()).toBeNull();
    await adapter.save(sample);
    const loaded = await adapter.load();
    expect(loaded?.project.name).toBe(sample.project.name);
    expect(loaded?.openTabs).toEqual(['index.html']);
    expect(loaded?.activePath).toBe('index.html');
    await adapter.clear();
    expect(await adapter.load()).toBeNull();
  });

  it('localStorage adapter writes primary + recovery and recovers (success/edge)', async () => {
    const storage = fakeStorage();
    const adapter = new LocalStorageProjectStorage(storage);
    await adapter.save(sample);
    expect(storage.data.size).toBe(2);
    expect(adapter.loadSync()?.project.name).toBe(sample.project.name);
    storage.data.delete('rscode.project.v1');
    expect((await adapter.load())?.savedAt).toBe(sample.savedAt);
    await adapter.clear();
    expect(await adapter.load()).toBeNull();
  });

  it('corrupt or invalid data loads as null, invalid save rejects (failure)', async () => {
    const storage = fakeStorage();
    storage.setItem('rscode.project.v1', '{bukan json');
    expect(new LocalStorageProjectStorage(storage).loadSync()).toBeNull();
    expect(parsePersistedProject({ project: { name: 'x', files: { '../evil': '' }, folders: [] } })).toBeNull();
    expect(parsePersistedProject('teks')).toBeNull();
    await expect(new MemoryProjectStorage().save({ ...sample, project: { name: '', files: {}, folders: [] } })).rejects.toThrow();
  });
});
