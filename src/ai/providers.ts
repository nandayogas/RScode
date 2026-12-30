/**
 * RScode Phase 3 — multi-provider AI gateway (OpenAI-compatible).
 *
 * Scope and honesty notes:
 * - Every provider here speaks the OpenAI-compatible `POST /chat/completions`
 *   shape. Providers with a different native protocol are NOT claimed to work
 *   unless they expose an OpenAI-compatible endpoint the user configures.
 * - API keys live only in memory / sessionStorage (handled by the UI layer).
 *   Nothing in this module logs, exports, or persists a key, and error text
 *   is scrubbed of configured keys before it is returned.
 * - `fetch` is injectable so routing/fallback/streaming are unit-testable
 *   without a real provider. Real-provider streaming is BELUM DITES until a
 *   user runs it with their own key on a device.
 */

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  /** Placeholder hint only; the user must confirm a model their account can use. */
  modelHint: string;
  requiresApiKey: boolean;
}

export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelHint: 'nama-model-openai', requiresApiKey: true },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', modelHint: 'provider/model', requiresApiKey: true },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', modelHint: 'nama-model-groq', requiresApiKey: true },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', modelHint: 'nama-model-deepseek', requiresApiKey: true },
  { id: 'ollama-local', label: 'Ollama (lokal/LAN)', baseUrl: 'http://localhost:11434/v1', modelHint: 'nama-model-lokal', requiresApiKey: false },
  { id: 'custom', label: 'Custom OpenAI-compatible', baseUrl: '', modelHint: 'nama-model', requiresApiKey: true },
] as const;

export interface ProviderConfig {
  /** Stable local id for this configured entry (not a secret). */
  id: string;
  label: string;
  baseUrl: string;
  model: string;
  /** Session-only secret. Never log/export/persist outside sessionStorage. */
  apiKey: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** True when counts are local estimates, not provider-reported usage. */
  estimated: boolean;
}

export function presetById(id: string): ProviderPreset | null {
  return PROVIDER_PRESETS.find((preset) => preset.id === id) ?? null;
}

export function configFromPreset(preset: ProviderPreset, uniqueSuffix: string): ProviderConfig {
  return {
    id: `${preset.id}-${uniqueSuffix}`,
    label: preset.label,
    baseUrl: preset.baseUrl,
    model: '',
    apiKey: '',
  };
}

/** Resolve a base URL to the chat-completions endpoint. */
export function resolveEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
}

export function validateProviderConfig(config: ProviderConfig): string[] {
  const errors: string[] = [];
  const baseUrl = config.baseUrl.trim();
  if (!baseUrl) errors.push('Base URL kosong.');
  else {
    try {
      const url = new URL(baseUrl);
      const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1';
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
        errors.push('Base URL harus https (http hanya untuk localhost) agar API key tidak dikirim plaintext.');
      }
      if (url.username || url.password) errors.push('Base URL tidak boleh berisi kredensial.');
    } catch {
      errors.push('Base URL bukan URL yang valid.');
    }
  }
  if (!config.model.trim()) errors.push('Model kosong.');
  return errors;
}

export function isProviderReady(config: ProviderConfig): boolean {
  return validateProviderConfig(config).length === 0;
}

/** HTTP statuses where trying the next provider in the fallback order makes sense. */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || (status >= 500 && status <= 599);
}

export function redactSecrets(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    const value = secret.trim();
    if (value.length >= 4) result = result.split(value).join('[API KEY DISEMBUNYIKAN]');
  }
  // Also scrub anything that merely looks like a bearer token / sk- key.
  return result
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/g, 'Bearer [DISEMBUNYIKAN]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[API KEY DISEMBUNYIKAN]');
}

export interface ChatRequestOptions {
  stream?: boolean;
  temperature?: number;
}

export interface BuiltChatRequest {
  url: string;
  init: {
    method: 'POST';
    headers: Record<string, string>;
    body: string;
  };
}

/** Build the HTTP request. The API key goes only in the Authorization header. */
export function buildChatRequest(
  config: ProviderConfig,
  messages: readonly ChatMessage[],
  options: ChatRequestOptions = {},
): BuiltChatRequest {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = config.apiKey.trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  const payload: Record<string, unknown> = {
    model: config.model.trim(),
    messages: messages.map((message) => ({ role: message.role, content: message.content })),
    stream: options.stream === true,
  };
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    payload.temperature = Math.min(2, Math.max(0, options.temperature));
  }
  return {
    url: resolveEndpoint(config.baseUrl),
    init: { method: 'POST', headers, body: JSON.stringify(payload) },
  };
}

function usageFromUnknown(value: unknown): ProviderUsage | null {
  if (!value || typeof value !== 'object') return null;
  const usage = value as Record<string, unknown>;
  const prompt = Number(usage.prompt_tokens);
  const completion = Number(usage.completion_tokens);
  const total = Number(usage.total_tokens);
  if (![prompt, completion, total].some((entry) => Number.isFinite(entry) && entry >= 0)) return null;
  const promptTokens = Number.isFinite(prompt) && prompt >= 0 ? Math.round(prompt) : 0;
  const completionTokens = Number.isFinite(completion) && completion >= 0 ? Math.round(completion) : 0;
  return {
    promptTokens,
    completionTokens,
    totalTokens: Number.isFinite(total) && total >= 0 ? Math.round(total) : promptTokens + completionTokens,
    estimated: false,
  };
}

export type ParsedChatResponse =
  | { ok: true; content: string; usage: ProviderUsage | null; finishReason: string | null }
  | { ok: false; error: string };

/** Parse a non-streaming OpenAI-compatible chat completion body. */
export function parseChatResponse(data: unknown): ParsedChatResponse {
  if (!data || typeof data !== 'object') return { ok: false, error: 'Respons provider bukan objek JSON.' };
  const root = data as Record<string, unknown>;
  if (root.error && typeof root.error === 'object') {
    const message = (root.error as Record<string, unknown>).message;
    return { ok: false, error: typeof message === 'string' && message ? message : 'Provider mengembalikan error.' };
  }
  const choices = root.choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    return { ok: false, error: 'Respons provider tidak berisi choices.' };
  }
  const first = choices[0] as Record<string, unknown> | null;
  const message = first && typeof first === 'object' ? (first.message as Record<string, unknown> | undefined) : undefined;
  const rawContent = message?.content;
  let content = '';
  if (typeof rawContent === 'string') content = rawContent;
  else if (Array.isArray(rawContent)) {
    content = rawContent
      .map((part) => {
        if (!part || typeof part !== 'object') return '';
        const record = part as Record<string, unknown>;
        return typeof record.text === 'string' ? record.text : '';
      })
      .join('');
  }
  if (!content) return { ok: false, error: 'Respons provider tidak berisi teks jawaban.' };
  return {
    ok: true,
    content,
    usage: usageFromUnknown(root.usage),
    finishReason: typeof first?.finish_reason === 'string' ? first.finish_reason : null,
  };
}

export type SseEvent =
  | { type: 'delta'; text: string }
  | { type: 'usage'; usage: ProviderUsage }
  | { type: 'error'; message: string }
  | { type: 'done' };

/**
 * Pure SSE chunk parser: feed it the accumulated buffer, get complete events
 * plus the incomplete remainder to prepend to the next network chunk.
 * Handles `data: [DONE]`, delta content, final usage chunks, comments and
 * keep-alive lines. Malformed JSON data lines become error events, not throws.
 */
export function parseSseEvents(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  for (const block of blocks) {
    const dataLines = block
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice('data:'.length).trimStart());
    if (dataLines.length === 0) continue; // comment / keep-alive / event-only block
    const data = dataLines.join('\n').trim();
    if (!data) continue;
    if (data === '[DONE]') {
      events.push({ type: 'done' });
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      events.push({ type: 'error', message: 'Chunk streaming provider bukan JSON valid.' });
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const root = parsed as Record<string, unknown>;
    if (root.error && typeof root.error === 'object') {
      const message = (root.error as Record<string, unknown>).message;
      events.push({ type: 'error', message: typeof message === 'string' && message ? message : 'Provider mengembalikan error streaming.' });
      continue;
    }
    const choices = root.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown> | null;
      const delta = first && typeof first === 'object' ? (first.delta as Record<string, unknown> | undefined) : undefined;
      const text = delta?.content;
      if (typeof text === 'string' && text) events.push({ type: 'delta', text });
      else if (Array.isArray(text)) {
        const joined = text
          .map((part) => (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string'
            ? ((part as Record<string, unknown>).text as string)
            : ''))
          .join('');
        if (joined) events.push({ type: 'delta', text: joined });
      }
    }
    const usage = usageFromUnknown(root.usage);
    if (usage) events.push({ type: 'usage', usage });
  }
  return { events, rest };
}

/** Rough local estimate (~4 chars/token). Always labeled estimated. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateUsage(messages: readonly ChatMessage[], completion: string): ProviderUsage {
  const promptTokens = messages.reduce((sum, message) => sum + estimateTokens(message.content) + 4, 0);
  const completionTokens = estimateTokens(completion);
  return { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, estimated: true };
}

export interface UsageSnapshot {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** True if any recorded usage was a local estimate. */
  includesEstimates: boolean;
  perProvider: Record<string, { requests: number; totalTokens: number }>;
}

/** In-memory usage accounting. Contains no keys and is never persisted by this module. */
export class UsageTracker {
  private requests = 0;
  private promptTokens = 0;
  private completionTokens = 0;
  private totalTokens = 0;
  private includesEstimates = false;
  private perProvider = new Map<string, { requests: number; totalTokens: number }>();

  record(providerId: string, usage: ProviderUsage): void {
    this.requests += 1;
    this.promptTokens += usage.promptTokens;
    this.completionTokens += usage.completionTokens;
    this.totalTokens += usage.totalTokens;
    if (usage.estimated) this.includesEstimates = true;
    const entry = this.perProvider.get(providerId) ?? { requests: 0, totalTokens: 0 };
    entry.requests += 1;
    entry.totalTokens += usage.totalTokens;
    this.perProvider.set(providerId, entry);
  }

  snapshot(): UsageSnapshot {
    return {
      requests: this.requests,
      promptTokens: this.promptTokens,
      completionTokens: this.completionTokens,
      totalTokens: this.totalTokens,
      includesEstimates: this.includesEstimates,
      perProvider: Object.fromEntries([...this.perProvider.entries()].map(([id, value]) => [id, { ...value }])),
    };
  }

  reset(): void {
    this.requests = 0;
    this.promptTokens = 0;
    this.completionTokens = 0;
    this.totalTokens = 0;
    this.includesEstimates = false;
    this.perProvider.clear();
  }
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
  body?: ReadableStream<Uint8Array> | null;
}

export type FetchLike = (
  url: string,
  init: BuiltChatRequest['init'] & { signal?: AbortSignal },
) => Promise<FetchResponseLike>;

export interface ProviderAttempt {
  providerId: string;
  label: string;
  status: number | null;
  error: string | null;
  retryable: boolean;
}

export type ChatCompletionResult =
  | {
      ok: true;
      content: string;
      providerId: string;
      label: string;
      model: string;
      usage: ProviderUsage;
      attempts: ProviderAttempt[];
      streamed: boolean;
    }
  | { ok: false; error: string; attempts: ProviderAttempt[]; cancelled: boolean };

export interface ChatCompletionOptions {
  /** Ordered fallback list: index 0 is tried first. */
  providers: readonly ProviderConfig[];
  messages: readonly ChatMessage[];
  fetchImpl?: FetchLike;
  signal?: AbortSignal;
  stream?: boolean;
  temperature?: number;
  /** Called with the accumulated text as streaming deltas arrive. */
  onDelta?: (accumulated: string, delta: string) => void;
  usageTracker?: UsageTracker;
}

function isAbortError(caught: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' && caught instanceof DOMException && caught.name === 'AbortError') ||
    (caught instanceof Error && caught.name === 'AbortError')
  );
}

async function readStreamedContent(
  response: FetchResponseLike,
  onDelta: ChatCompletionOptions['onDelta'],
): Promise<{ content: string; usage: ProviderUsage | null } | { error: string }> {
  const reader = response.body?.getReader();
  if (!reader) return { error: 'Provider tidak menyediakan stream.' };
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let usage: ProviderUsage | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    const parsed = parseSseEvents(buffer);
    buffer = parsed.rest;
    for (const event of parsed.events) {
      if (event.type === 'delta') {
        content += event.text;
        onDelta?.(content, event.text);
      } else if (event.type === 'usage') usage = event.usage;
      else if (event.type === 'error') return { error: event.message };
    }
    if (done) break;
  }
  // Flush any trailing complete block that arrived without a blank line.
  const tail = parseSseEvents(`${buffer}\n\n`);
  for (const event of tail.events) {
    if (event.type === 'delta') {
      content += event.text;
      onDelta?.(content, event.text);
    } else if (event.type === 'usage') usage = event.usage;
    else if (event.type === 'error') return { error: event.message };
  }
  if (!content) return { error: 'Stream provider selesai tanpa teks jawaban.' };
  return { content, usage };
}

/**
 * Router: try providers in order, falling back only on retryable failures
 * (408/409/425/429/5xx, network errors, unreadable/empty responses).
 * Non-retryable failures (400/401/403/404, invalid config) stop immediately
 * so a wrong key/model is reported instead of silently burning fallbacks.
 * Cancellation via AbortSignal stops everything and never falls back.
 * If streaming already delivered partial text, a later stream failure is
 * reported instead of falling back (which would duplicate output).
 */
export async function chatCompletion(options: ChatCompletionOptions): Promise<ChatCompletionResult> {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init) as Promise<FetchResponseLike>);
  const attempts: ProviderAttempt[] = [];
  const secrets = options.providers.map((provider) => provider.apiKey);
  const clean = (text: string) => redactSecrets(text, secrets);

  if (options.providers.length === 0) {
    return { ok: false, error: 'Belum ada provider AI yang dikonfigurasi.', attempts, cancelled: false };
  }
  if (options.messages.length === 0) {
    return { ok: false, error: 'Tidak ada pesan untuk dikirim ke AI.', attempts, cancelled: false };
  }

  for (const provider of options.providers) {
    if (options.signal?.aborted) {
      return { ok: false, error: 'Permintaan dibatalkan.', attempts, cancelled: true };
    }
    const configErrors = validateProviderConfig(provider);
    if (configErrors.length > 0) {
      const error = `${provider.label}: ${configErrors.join(' ')}`;
      attempts.push({ providerId: provider.id, label: provider.label, status: null, error, retryable: false });
      return { ok: false, error, attempts, cancelled: false };
    }
    const request = buildChatRequest(provider, options.messages, {
      stream: options.stream,
      temperature: options.temperature,
    });
    let deliveredPartial = false;
    try {
      const response = await fetchImpl(request.url, { ...request.init, signal: options.signal });
      if (!response.ok) {
        let detail = '';
        try {
          detail = clean((await response.text()).slice(0, 300)).trim();
        } catch {
          detail = '';
        }
        const retryable = isRetryableStatus(response.status);
        const error = `${provider.label} mengembalikan HTTP ${response.status}.${detail ? ` ${detail}` : ' Periksa base URL, model, dan API key.'}`;
        attempts.push({ providerId: provider.id, label: provider.label, status: response.status, error, retryable });
        if (retryable) continue;
        return { ok: false, error, attempts, cancelled: false };
      }

      let content: string;
      let usage: ProviderUsage | null;
      let streamed = false;
      const contentTypeStream = options.stream === true && response.body != null;
      if (contentTypeStream) {
        const result = await readStreamedContent(response, (accumulated, delta) => {
          deliveredPartial = true;
          options.onDelta?.(accumulated, delta);
        });
        if ('error' in result) {
          const error = clean(`${provider.label}: ${result.error}`);
          attempts.push({ providerId: provider.id, label: provider.label, status: response.status, error, retryable: !deliveredPartial });
          if (deliveredPartial) return { ok: false, error: `${error} Jawaban parsial sudah ditampilkan; fallback tidak dijalankan agar tidak duplikat.`, attempts, cancelled: false };
          continue;
        }
        content = result.content;
        usage = result.usage;
        streamed = true;
      } else {
        let data: unknown;
        try {
          data = await response.json();
        } catch {
          const error = `${provider.label}: respons bukan JSON valid.`;
          attempts.push({ providerId: provider.id, label: provider.label, status: response.status, error, retryable: true });
          continue;
        }
        const parsed = parseChatResponse(data);
        if (!parsed.ok) {
          const error = clean(`${provider.label}: ${parsed.error}`);
          attempts.push({ providerId: provider.id, label: provider.label, status: response.status, error, retryable: true });
          continue;
        }
        content = parsed.content;
        usage = parsed.usage;
      }

      const finalUsage = usage ?? estimateUsage(options.messages, content);
      options.usageTracker?.record(provider.id, finalUsage);
      attempts.push({ providerId: provider.id, label: provider.label, status: response.status, error: null, retryable: false });
      return {
        ok: true,
        content,
        providerId: provider.id,
        label: provider.label,
        model: provider.model.trim(),
        usage: finalUsage,
        attempts,
        streamed,
      };
    } catch (caught) {
      if (isAbortError(caught) || options.signal?.aborted) {
        return { ok: false, error: 'Permintaan dibatalkan atau timeout.', attempts, cancelled: true };
      }
      const message = caught instanceof Error ? caught.message : 'Permintaan jaringan gagal.';
      const error = clean(`${provider.label}: ${message}`);
      attempts.push({ providerId: provider.id, label: provider.label, status: null, error, retryable: !deliveredPartial });
      if (deliveredPartial) return { ok: false, error, attempts, cancelled: false };
      continue; // network-level failure: retryable, try next provider
    }
  }

  const last = attempts[attempts.length - 1];
  return {
    ok: false,
    error: last?.error
      ? `Semua provider gagal. Terakhir: ${last.error}`
      : 'Semua provider gagal tanpa detail.',
    attempts,
    cancelled: false,
  };
}
