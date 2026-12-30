import { describe, expect, it, vi } from 'vitest';
import {
  PROVIDER_PRESETS,
  UsageTracker,
  buildChatRequest,
  chatCompletion,
  estimateTokens,
  isRetryableStatus,
  parseChatResponse,
  parseSseEvents,
  redactSecrets,
  resolveEndpoint,
  validateProviderConfig,
  type FetchLike,
  type FetchResponseLike,
  type ProviderConfig,
} from './providers';

const providerA: ProviderConfig = { id: 'a', label: 'Provider A', baseUrl: 'https://a.example/v1', model: 'model-a', apiKey: 'sk-secret-a-123456' };
const providerB: ProviderConfig = { id: 'b', label: 'Provider B', baseUrl: 'https://b.example/v1/', model: 'model-b', apiKey: 'sk-secret-b-123456' };
const messages = [{ role: 'user' as const, content: 'halo' }];

function jsonResponse(status: number, body: unknown): FetchResponseLike {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    body: null,
  };
}

function sseResponse(chunks: string[]): FetchResponseLike {
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    json: async () => { throw new Error('not json'); },
    text: async () => chunks.join(''),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  };
}

describe('provider presets and config', () => {
  it('offers OpenAI-compatible presets plus custom, with endpoint resolution', () => {
    expect(PROVIDER_PRESETS.map((preset) => preset.id)).toContain('custom');
    expect(resolveEndpoint('https://api.openai.com/v1/')).toBe('https://api.openai.com/v1/chat/completions');
    expect(resolveEndpoint('https://x.example/v1/chat/completions')).toBe('https://x.example/v1/chat/completions');
    expect(resolveEndpoint('  ')).toBe('');
  });

  it('validates config: https required except localhost, model required, no URL credentials', () => {
    expect(validateProviderConfig(providerA)).toEqual([]);
    expect(validateProviderConfig({ ...providerA, baseUrl: 'http://api.example/v1' }).join(' ')).toMatch(/https/);
    expect(validateProviderConfig({ ...providerA, baseUrl: 'http://localhost:11434/v1' })).toEqual([]);
    expect(validateProviderConfig({ ...providerA, model: ' ' }).join(' ')).toMatch(/Model/);
    expect(validateProviderConfig({ ...providerA, baseUrl: 'https://user:pass@api.example/v1' }).join(' ')).toMatch(/kredensial/);
    expect(validateProviderConfig({ ...providerA, baseUrl: 'bukan-url' }).join(' ')).toMatch(/valid/);
  });

  it('builds requests with the key only in the Authorization header', () => {
    const request = buildChatRequest(providerA, messages, { stream: true, temperature: 5 });
    expect(request.url).toBe('https://a.example/v1/chat/completions');
    expect(request.init.headers.Authorization).toBe('Bearer sk-secret-a-123456');
    expect(request.init.body).not.toContain('sk-secret-a');
    expect(JSON.parse(request.init.body)).toMatchObject({ model: 'model-a', stream: true, temperature: 2 });
    const noKey = buildChatRequest({ ...providerA, apiKey: '' }, messages);
    expect(noKey.init.headers.Authorization).toBeUndefined();
  });

  it('classifies retryable statuses and redacts secrets', () => {
    expect([408, 429, 500, 503].every(isRetryableStatus)).toBe(true);
    expect([200, 400, 401, 403, 404].some(isRetryableStatus)).toBe(false);
    expect(redactSecrets('gagal Bearer abcdefgh1234 dan sk-abcdefgh1234', [])).not.toContain('abcdefgh1234');
    expect(redactSecrets('key=sk-secret-a-123456', ['sk-secret-a-123456'])).not.toContain('sk-secret-a');
  });
});

describe('response and SSE parsing', () => {
  it('parses string and multipart content plus provider usage', () => {
    expect(parseChatResponse({ choices: [{ message: { content: 'jawaban' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }))
      .toMatchObject({ ok: true, content: 'jawaban', usage: { totalTokens: 5, estimated: false } });
    expect(parseChatResponse({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] }))
      .toMatchObject({ ok: true, content: 'ab' });
  });

  it('rejects empty/error/malformed responses', () => {
    expect(parseChatResponse(null).ok).toBe(false);
    expect(parseChatResponse({ choices: [] }).ok).toBe(false);
    expect(parseChatResponse({ choices: [{ message: { content: '' } }] }).ok).toBe(false);
    expect(parseChatResponse({ error: { message: 'model tidak ada' } })).toMatchObject({ ok: false, error: 'model tidak ada' });
  });

  it('parses SSE deltas across chunk boundaries, usage, done, comments, bad JSON', () => {
    const first = parseSseEvents(': keep-alive\n\ndata: {"choices":[{"delta":{"content":"Ha"}}]}\n\ndata: {"choices":[{"delta":{"content":"lo');
    expect(first.events).toEqual([{ type: 'delta', text: 'Ha' }]);
    const second = parseSseEvents(`${first.rest}"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":1,"completion_tokens":2,"total_tokens":3}}\n\ndata: [DONE]\n\n`);
    expect(second.events).toEqual([
      { type: 'delta', text: 'lo' },
      { type: 'usage', usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3, estimated: false } },
      { type: 'done' },
    ]);
    expect(parseSseEvents('data: bukan-json\n\n').events[0]?.type).toBe('error');
    expect(parseSseEvents('data: {"error":{"message":"kuota habis"}}\n\n').events).toEqual([{ type: 'error', message: 'kuota habis' }]);
  });

  it('estimates tokens and tracks usage per provider without secrets', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('12345678')).toBe(2);
    const tracker = new UsageTracker();
    tracker.record('a', { promptTokens: 10, completionTokens: 5, totalTokens: 15, estimated: true });
    tracker.record('b', { promptTokens: 1, completionTokens: 1, totalTokens: 2, estimated: false });
    const snapshot = tracker.snapshot();
    expect(snapshot).toMatchObject({ requests: 2, totalTokens: 17, includesEstimates: true });
    expect(snapshot.perProvider.a).toEqual({ requests: 1, totalTokens: 15 });
    expect(JSON.stringify(snapshot)).not.toContain('sk-');
    tracker.reset();
    expect(tracker.snapshot().requests).toBe(0);
  });
});

describe('provider router with fallback', () => {
  it('falls back in order on retryable HTTP errors and records attempts', async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) =>
      url.includes('a.example')
        ? jsonResponse(429, 'rate limited')
        : jsonResponse(200, { choices: [{ message: { content: 'dari B' } }] }));
    const tracker = new UsageTracker();
    const result = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl, usageTracker: tracker });
    expect(result).toMatchObject({ ok: true, content: 'dari B', providerId: 'b', streamed: false });
    if (result.ok) {
      expect(result.attempts.map((attempt) => [attempt.providerId, attempt.status])).toEqual([['a', 429], ['b', 200]]);
      expect(result.usage.estimated).toBe(true);
    }
    expect(tracker.snapshot().requests).toBe(1);
  });

  it('stops immediately on non-retryable errors and never leaks the key', async () => {
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse(401, 'invalid key sk-secret-a-123456'));
    const result = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl });
    expect(result.ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    if (!result.ok) expect(result.error).not.toContain('sk-secret-a');
  });

  it('falls back on network failure; reports all-providers-failed honestly', async () => {
    const flaky = vi.fn<FetchLike>(async (url) => {
      if (url.includes('a.example')) throw new TypeError('network down');
      return jsonResponse(200, { choices: [{ message: { content: 'ok' } }] });
    });
    expect(await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl: flaky }))
      .toMatchObject({ ok: true, content: 'ok' });

    const down = vi.fn<FetchLike>(async () => { throw new TypeError('offline'); });
    const failed = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl: down });
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).toMatch(/Semua provider gagal/);
      expect(failed.attempts).toHaveLength(2);
    }
  });

  it('streams deltas via reader and uses provider usage from the final chunk', async () => {
    const seen: string[] = [];
    const fetchImpl = vi.fn<FetchLike>(async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"Ha"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}\n\ndata: [DONE]\n\n',
    ]));
    const result = await chatCompletion({
      providers: [providerA], messages, fetchImpl, stream: true,
      onDelta: (accumulated) => seen.push(accumulated),
    });
    expect(result).toMatchObject({ ok: true, content: 'Halo', streamed: true, usage: { totalTokens: 6, estimated: false } });
    expect(seen).toEqual(['Ha', 'Halo']);
  });

  it('does not fall back after partial streaming output', async () => {
    const fetchImpl = vi.fn<FetchLike>(async (url) => {
      if (url.includes('b.example')) return jsonResponse(200, { choices: [{ message: { content: 'B' } }] });
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"sebagian"}}]}\n\n',
        'data: {"error":{"message":"stream putus"}}\n\n',
      ]);
    });
    const result = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl, stream: true });
    expect(result.ok).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('honors AbortSignal before and during requests without fallback', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = vi.fn<FetchLike>(async () => jsonResponse(200, { choices: [{ message: { content: 'x' } }] }));
    const preAborted = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl, signal: controller.signal });
    expect(preAborted).toMatchObject({ ok: false, cancelled: true });
    expect(fetchImpl).not.toHaveBeenCalled();

    const aborting = vi.fn<FetchLike>(async () => { throw new DOMException('aborted', 'AbortError'); });
    const during = await chatCompletion({ providers: [providerA, providerB], messages, fetchImpl: aborting });
    expect(during).toMatchObject({ ok: false, cancelled: true });
    expect(aborting).toHaveBeenCalledTimes(1);
  });

  it('rejects empty provider list, empty messages, and invalid config clearly', async () => {
    expect((await chatCompletion({ providers: [], messages })).ok).toBe(false);
    expect((await chatCompletion({ providers: [providerA], messages: [] })).ok).toBe(false);
    const invalid = await chatCompletion({ providers: [{ ...providerA, model: '' }], messages, fetchImpl: vi.fn() });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) expect(invalid.error).toMatch(/Model kosong/);
  });
});
