/**
 * Project storage abstraction (Phase 2).
 *
 * The interface is async so a future Android adapter (app-private storage /
 * Storage Access Framework via Tauri commands) can implement it without
 * changing callers. Today there are two implementations:
 *  - LocalStorageProjectStorage: what the app actually uses now.
 *  - MemoryProjectStorage: tests and previews.
 * The Android SAF/app-private adapter contract is documented in
 * docs/PHASE2.md and is BELUM DITES on a real device.
 */
import { isValidProjectState, type ProjectState } from './fs';
import type { KeyValueStorage } from './settings';

export interface PersistedProject {
  project: ProjectState;
  openTabs: string[];
  activePath: string | null;
  savedAt: string;
}

export interface ProjectStorageAdapter {
  readonly id: string;
  load(): Promise<PersistedProject | null>;
  save(data: PersistedProject): Promise<void>;
  clear(): Promise<void>;
}

export const PROJECT_STORAGE_KEY = 'rscode.project.v1';
export const PROJECT_RECOVERY_KEY = 'rscode.recovery.v1';

/** Validate/normalise unknown parsed JSON into PersistedProject, or null. */
export function parsePersistedProject(value: unknown): PersistedProject | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<PersistedProject>;
  if (!isValidProjectState(candidate.project)) return null;
  const project = candidate.project;
  const openTabs = Array.isArray(candidate.openTabs)
    ? candidate.openTabs.filter((path): path is string => typeof path === 'string' && project.files[path] !== undefined)
    : [];
  const activePath =
    typeof candidate.activePath === 'string' && project.files[candidate.activePath] !== undefined
      ? candidate.activePath
      : openTabs[0] ?? null;
  return {
    project,
    openTabs,
    activePath,
    savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt : '',
  };
}

export class LocalStorageProjectStorage implements ProjectStorageAdapter {
  readonly id = 'local-storage';
  private readonly storage: KeyValueStorage;
  private readonly primaryKey: string;
  private readonly recoveryKey: string;

  constructor(storage: KeyValueStorage, primaryKey = PROJECT_STORAGE_KEY, recoveryKey = PROJECT_RECOVERY_KEY) {
    this.storage = storage;
    this.primaryKey = primaryKey;
    this.recoveryKey = recoveryKey;
  }

  /** Synchronous load for first paint in the UI; `load()` wraps this. */
  loadSync(): PersistedProject | null {
    try {
      const raw = this.storage.getItem(this.primaryKey) ?? this.storage.getItem(this.recoveryKey);
      if (!raw) return null;
      return parsePersistedProject(JSON.parse(raw) as unknown);
    } catch {
      return null;
    }
  }

  async load(): Promise<PersistedProject | null> {
    return this.loadSync();
  }

  async save(data: PersistedProject): Promise<void> {
    const serialized = JSON.stringify(data);
    // Recovery copy first: if the primary write fails midway, recovery survives.
    this.storage.setItem(this.recoveryKey, serialized);
    this.storage.setItem(this.primaryKey, serialized);
  }

  async clear(): Promise<void> {
    this.storage.removeItem?.(this.primaryKey);
    this.storage.removeItem?.(this.recoveryKey);
  }
}

export class MemoryProjectStorage implements ProjectStorageAdapter {
  readonly id = 'memory';
  private data: PersistedProject | null = null;

  async load(): Promise<PersistedProject | null> {
    return this.data ? parsePersistedProject(JSON.parse(JSON.stringify(this.data)) as unknown) : null;
  }

  async save(data: PersistedProject): Promise<void> {
    const parsed = parsePersistedProject(JSON.parse(JSON.stringify(data)) as unknown);
    if (!parsed) throw new Error('Data proyek tidak valid untuk disimpan.');
    this.data = parsed;
  }

  async clear(): Promise<void> {
    this.data = null;
  }
}
