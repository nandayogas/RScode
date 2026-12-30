/**
 * Editor/UI settings with validation + persistence .
 * Storage is injected so this stays testable without a DOM.
 */

export type ThemeName = 'dark' | 'light';
/** Layout preference: auto = desktop on wide screens, mobile otherwise. */
export type LayoutMode = 'auto' | 'mobile' | 'desktop';

export interface Settings {
  theme: ThemeName;
  /** Editor font size in px, clamped to 10..24. */
  fontSize: number;
  /** Tab width, clamped to 1..8. */
  tabSize: number;
  wordWrap: boolean;
  /** Public https privacy-policy URL for Play listing + in-app link. '' = not set yet. */
  privacyPolicyUrl: string;
  /** Selected marketplace theme entry id ('' = default theme). */
  marketplaceThemeId: string;
  /** Accent color token (#rrggbb) applied as --rscode-accent. */
  accentColor: string;
  layoutMode: LayoutMode;
}

export const DEFAULT_ACCENT_COLOR = '#2563eb';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  fontSize: 14,
  tabSize: 2,
  wordWrap: true,
  privacyPolicyUrl: '',
  marketplaceThemeId: '',
  accentColor: DEFAULT_ACCENT_COLOR,
  layoutMode: 'auto',
};

export const SETTINGS_KEY = 'rscode.settings.v1';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function validPrivacyUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.toString();
  } catch {
    return '';
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

/** Validate unknown input (parsed JSON, partial updates) into safe Settings. Never throws. */
export function validateSettings(value: unknown): Settings {
  if (!value || typeof value !== 'object') return { ...DEFAULT_SETTINGS };
  const candidate = value as Partial<Settings>;
  return {
    theme: candidate.theme === 'light' || candidate.theme === 'dark' ? candidate.theme : DEFAULT_SETTINGS.theme,
    fontSize: clampInt(candidate.fontSize, 10, 24, DEFAULT_SETTINGS.fontSize),
    tabSize: clampInt(candidate.tabSize, 1, 8, DEFAULT_SETTINGS.tabSize),
    wordWrap: typeof candidate.wordWrap === 'boolean' ? candidate.wordWrap : DEFAULT_SETTINGS.wordWrap,
    privacyPolicyUrl: validPrivacyUrl(candidate.privacyPolicyUrl),
    marketplaceThemeId: typeof candidate.marketplaceThemeId === 'string'
      && /^[a-z][a-z0-9-]{2,63}$/.test(candidate.marketplaceThemeId)
      ? candidate.marketplaceThemeId
      : '',
    accentColor: typeof candidate.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(candidate.accentColor)
      ? candidate.accentColor.toLowerCase()
      : DEFAULT_ACCENT_COLOR,
    layoutMode: candidate.layoutMode === 'mobile' || candidate.layoutMode === 'desktop' || candidate.layoutMode === 'auto'
      ? candidate.layoutMode
      : DEFAULT_SETTINGS.layoutMode,
  };
}

export function loadSettings(storage: KeyValueStorage | null | undefined): Settings {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return validateSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persist settings (validated first). Returns the settings actually stored. */
export function saveSettings(storage: KeyValueStorage | null | undefined, settings: Settings): Settings {
  const validated = validateSettings(settings);
  if (storage) {
    try {
      storage.setItem(SETTINGS_KEY, JSON.stringify(validated));
    } catch {
      // Storage full/unavailable: settings still apply for this session.
    }
  }
  return validated;
}
