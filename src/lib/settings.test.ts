import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, validateSettings, type KeyValueStorage } from './settings';

function fakeStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

describe('settings', () => {
  it('validates and clamps values (success)', () => {
    expect(validateSettings({ theme: 'light', fontSize: 18, tabSize: 4, wordWrap: false })).toEqual({
      theme: 'light', fontSize: 18, tabSize: 4, wordWrap: false,
      privacyPolicyUrl: '', marketplaceThemeId: '', accentColor: '#2563eb',
    });
    // Phase 6: privacy URL / marketplace theme tokens (success + failure)
    expect(validateSettings({
      privacyPolicyUrl: 'https://example.com/rscode/privacy',
      marketplaceThemeId: 'tema-senja',
      accentColor: '#EA580C',
    })).toMatchObject({
      privacyPolicyUrl: 'https://example.com/rscode/privacy',
      marketplaceThemeId: 'tema-senja',
      accentColor: '#ea580c',
    });
    expect(validateSettings({
      privacyPolicyUrl: 'http://example.com/privacy',
      marketplaceThemeId: 'Tema Jahat!',
      accentColor: 'red; } body { display:none',
    })).toMatchObject({ privacyPolicyUrl: '', marketplaceThemeId: '', accentColor: '#2563eb' });
    expect(validateSettings({ fontSize: 99, tabSize: 0 })).toMatchObject({ fontSize: 24, tabSize: 1 });
  });
  it('falls back to defaults for garbage (failure)', () => {
    expect(validateSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ theme: 'neon', fontSize: 'besar', wordWrap: 'ya' })).toEqual(DEFAULT_SETTINGS);
    const storage = fakeStorage();
    storage.setItem('rscode.settings.v1', '{rusak');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
  it('round-trips through storage (edge: partial + throwing storage)', () => {
    const storage = fakeStorage();
    const saved = saveSettings(storage, { ...DEFAULT_SETTINGS, theme: 'light', fontSize: 12.6, tabSize: 8, wordWrap: true });
    expect(saved.fontSize).toBe(13);
    expect(loadSettings(storage)).toEqual(saved);
    const throwing: KeyValueStorage = {
      getItem: () => { throw new Error('nope'); },
      setItem: () => { throw new Error('full'); },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(throwing, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});
