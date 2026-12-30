/**
 * API studio: HTTP request builder + executor (Phase 4).
 *
 * Safety rules (enforced before any fetch):
 * - Only https:// URLs, or http:// to localhost/127.0.0.1/[::1].
 * - Cloud metadata endpoints are blocked (169.254.169.254,
 *   metadata.google.internal, link-local and other private IPs).
 * - Credentials embedded in the URL are rejected.
 * - Request/response size caps; response body is truncated for display.
 * - History entries strip Authorization and other secret headers.
 * `fetch` is injected so execution is unit-testable without a network.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';

export interface ApiRequestSpec {
  method: HttpMethod;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface ApiResponseResult {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  bodyTruncated: boolean;
  durationMs: number;
}

export type ApiResult =
  | { ok: true; response: ApiResponseResult; requestUrl: string }
  | { ok: false; error: string };

export interface FetchResponseLike {
  status: number;
  statusText: string;
  headers: { forEach(callback: (value: string, key: string) => void): void };
  text(): Promise<string>;
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
) => Promise<FetchResponseLike>;

export const MAX_REQUEST_BODY_CHARS = 100_000;
export const MAX_RESPONSE_BODY_CHARS = 50_000;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_TIMEOUT_MS = 60_000;

const BLOCKED_HOSTS = new Set(['metadata.google.internal', 'metadata.google', 'instance-data']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function isPrivateIp(hostname: string): boolean {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true; // link-local incl. cloud metadata
    if (a === 0) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
  if (lower === '::' ) return true;
  return false;
}

/** Validate a target URL against the safety rules. Returns the parsed URL. */
export function validateApiUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: `URL tidak valid: ${raw}` };
  }
  const host = url.hostname.toLowerCase();
  if (BLOCKED_HOSTS.has(host) || host === '169.254.169.254') {
    return { ok: false, error: 'Endpoint metadata cloud diblokir demi keamanan.' };
  }
  if (url.username || url.password) {
    return { ok: false, error: 'Kredensial di dalam URL tidak diizinkan; pakai header Authorization.' };
  }
  const isLocal = LOCAL_HOSTS.has(host);
  if (url.protocol === 'http:') {
    if (!isLocal) return { ok: false, error: 'HTTP hanya diizinkan ke localhost. Gunakan HTTPS untuk host lain.' };
  } else if (url.protocol === 'https:') {
    if (!isLocal && isPrivateIp(host)) {
      return { ok: false, error: 'Alamat IP privat/link-local diblokir (perlindungan SSRF/metadata).' };
    }
  } else {
    return { ok: false, error: `Skema ${url.protocol} tidak diizinkan; gunakan https:// atau http://localhost.` };
  }
  return { ok: true, url };
}

/** Substitute {{var}} placeholders from env. Missing variables are an error. */
export function substituteEnv(
  text: string,
  env: Record<string, string>,
): { ok: true; value: string } | { ok: false; error: string } {
  const missing: string[] = [];
  const value = text.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (whole, name: string) => {
    if (Object.prototype.hasOwnProperty.call(env, name)) return env[name] ?? '';
    missing.push(name);
    return whole;
  });
  if (missing.length) {
    return { ok: false, error: `Variabel environment belum diisi: ${[...new Set(missing)].join(', ')}` };
  }
  return { ok: true, value };
}

/** Parse "Nama: nilai" header lines. Blank lines and # comments are skipped. */
export function parseHeadersText(text: string): { ok: true; headers: Record<string, string> } | { ok: false; error: string } {
  const headers: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return { ok: false, error: `Baris header tidak valid (format "Nama: nilai"): ${line}` };
    const name = line.slice(0, colon).trim();
    if (!/^[A-Za-z0-9-]+$/.test(name)) return { ok: false, error: `Nama header tidak valid: ${name}` };
    headers[name] = line.slice(colon + 1).trim();
  }
  return { ok: true, headers };
}

export function parseEnvText(text: string): { ok: true; env: Record<string, string> } | { ok: false; error: string } {
  const env: Record<string, string> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const equal = line.indexOf('=');
    if (equal <= 0) return { ok: false, error: `Baris environment tidak valid (format NAMA=nilai): ${line}` };
    const name = line.slice(0, equal).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return { ok: false, error: `Nama variabel tidak valid: ${name}` };
    env[name] = line.slice(equal + 1).trim();
  }
  return { ok: true, env };
}

const SECRET_HEADER = /^(authorization|proxy-authorization|x-api-key|api-key|cookie|x-auth-token)$/i;

/** Copy headers with secret values replaced, for history/logs. */
export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const redacted: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    redacted[name] = SECRET_HEADER.test(name) ? '••• (disembunyikan)' : value;
  }
  return redacted;
}

export interface ApiHistoryEntry {
  at: string;
  method: HttpMethod;
  url: string;
  headers: Record<string, string>;
  status: number | null;
  durationMs: number | null;
  error?: string;
}

export function makeHistoryEntry(
  spec: ApiRequestSpec,
  resolvedUrl: string,
  outcome: { status: number; durationMs: number } | { error: string },
  now: Date = new Date(),
): ApiHistoryEntry {
  const base: ApiHistoryEntry = {
    at: now.toISOString(),
    method: spec.method,
    url: resolvedUrl,
    headers: redactHeaders(spec.headers ?? {}),
    status: null,
    durationMs: null,
  };
  if ('error' in outcome) return { ...base, error: outcome.error };
  return { ...base, status: outcome.status, durationMs: outcome.durationMs };
}

export function addToHistory(history: ApiHistoryEntry[], entry: ApiHistoryEntry, cap = 50): ApiHistoryEntry[] {
  return [entry, ...history].slice(0, Math.max(1, cap));
}

/**
 * Execute a request with env substitution, safety validation, timeout and
 * size caps. Never throws; failures come back as { ok: false, error }.
 */
export async function executeApiRequest(
  spec: ApiRequestSpec,
  env: Record<string, string>,
  fetchFn: FetchLike,
  options: { maxResponseChars?: number; now?: () => number } = {},
): Promise<ApiResult> {
  const now = options.now ?? (() => Date.now());
  const urlSubstituted = substituteEnv(spec.url, env);
  if (!urlSubstituted.ok) return urlSubstituted;
  const validated = validateApiUrl(urlSubstituted.value);
  if (!validated.ok) return validated;

  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(spec.headers ?? {})) {
    const substituted = substituteEnv(value, env);
    if (!substituted.ok) return substituted;
    headers[name] = substituted.value;
  }

  let body: string | undefined;
  if (spec.body !== undefined && spec.body !== '') {
    if (spec.method === 'GET' || spec.method === 'HEAD') {
      return { ok: false, error: `Method ${spec.method} tidak boleh membawa body.` };
    }
    const substituted = substituteEnv(spec.body, env);
    if (!substituted.ok) return substituted;
    if (substituted.value.length > MAX_REQUEST_BODY_CHARS) {
      return { ok: false, error: `Body melebihi batas ${MAX_REQUEST_BODY_CHARS} karakter.` };
    }
    body = substituted.value;
  }

  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, spec.timeoutMs ?? DEFAULT_TIMEOUT_MS));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = now();
  try {
    const response = await fetchFn(validated.url.toString(), {
      method: spec.method,
      headers,
      ...(body !== undefined ? { body } : {}),
      signal: controller.signal,
    });
    const rawBody = await response.text();
    const maxChars = options.maxResponseChars ?? MAX_RESPONSE_BODY_CHARS;
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    return {
      ok: true,
      requestUrl: validated.url.toString(),
      response: {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
        body: rawBody.slice(0, maxChars),
        bodyTruncated: rawBody.length > maxChars,
        durationMs: Math.max(0, now() - started),
      },
    };
  } catch (caught) {
    if (controller.signal.aborted) {
      return { ok: false, error: `Request timeout setelah ${timeoutMs} ms.` };
    }
    const message = caught instanceof Error ? caught.message : String(caught);
    return { ok: false, error: `Request gagal: ${message}` };
  } finally {
    clearTimeout(timer);
  }
}
