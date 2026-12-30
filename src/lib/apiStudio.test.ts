import { describe, expect, it } from 'vitest';
import {
  addToHistory, executeApiRequest, makeHistoryEntry, parseEnvText, parseHeadersText,
  redactHeaders, substituteEnv, validateApiUrl, type FetchLike,
} from './apiStudio';

function fakeFetch(body: string, status = 200): { fetchFn: FetchLike; calls: Array<{ url: string; init: unknown }> } {
  const calls: Array<{ url: string; init: unknown }> = [];
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return {
      status,
      statusText: status === 200 ? 'OK' : 'Error',
      headers: {
        forEach(callback) {
          callback('application/json', 'content-type');
        },
      },
      text: async () => body,
    };
  };
  return { fetchFn, calls };
}

describe('api studio', () => {
  it('validasi URL: https dan http localhost saja', () => {
    expect(validateApiUrl('https://api.example.com/v1').ok).toBe(true);
    expect(validateApiUrl('http://localhost:3000/api').ok).toBe(true);
    expect(validateApiUrl('http://127.0.0.1:8080/').ok).toBe(true);
    expect(validateApiUrl('http://api.example.com/').ok).toBe(false);
    expect(validateApiUrl('ftp://example.com/').ok).toBe(false);
    expect(validateApiUrl('bukan url').ok).toBe(false);
    expect(validateApiUrl('https://user:pass@example.com/').ok).toBe(false);
  });

  it('endpoint metadata/privat diblokir', () => {
    expect(validateApiUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
    expect(validateApiUrl('https://169.254.169.254/').ok).toBe(false);
    expect(validateApiUrl('https://metadata.google.internal/computeMetadata/v1/').ok).toBe(false);
    expect(validateApiUrl('https://192.168.1.10/admin').ok).toBe(false);
    expect(validateApiUrl('https://10.0.0.5/').ok).toBe(false);
  });

  it('substitusi env dan variabel hilang', () => {
    expect(substituteEnv('https://{{host}}/{{path}}', { host: 'a.id', path: 'v1' }))
      .toEqual({ ok: true, value: 'https://a.id/v1' });
    const missing = substituteEnv('{{belum}}', {});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('belum');
  });

  it('parse header/env teks', () => {
    expect(parseHeadersText('Content-Type: application/json\n# komentar\nX-A: 1'))
      .toEqual({ ok: true, headers: { 'Content-Type': 'application/json', 'X-A': '1' } });
    expect(parseHeadersText('tanpa titik dua').ok).toBe(false);
    expect(parseEnvText('TOKEN=abc\nHOST=a.id')).toEqual({ ok: true, env: { TOKEN: 'abc', HOST: 'a.id' } });
    expect(parseEnvText('1SALAH=x').ok).toBe(false);
  });

  it('eksekusi sukses dengan fetch injeksi + env di header/body', async () => {
    const { fetchFn, calls } = fakeFetch('{"ok":true}');
    const result = await executeApiRequest(
      {
        method: 'POST',
        url: 'https://{{host}}/items',
        headers: { Authorization: 'Bearer {{token}}', 'Content-Type': 'application/json' },
        body: '{"nama":"{{nama}}"}',
      },
      { host: 'api.example.com', token: 'rahasia', nama: 'kopi' },
      fetchFn,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.response.status).toBe(200);
      expect(result.response.body).toBe('{"ok":true}');
      expect(result.response.headers['content-type']).toBe('application/json');
    }
    const init = calls[0]?.init as { headers: Record<string, string>; body: string };
    expect(calls[0]?.url).toBe('https://api.example.com/items');
    expect(init.headers.Authorization).toBe('Bearer rahasia');
    expect(init.body).toBe('{"nama":"kopi"}');
  });

  it('respons besar dipotong, GET berbody ditolak, URL berbahaya tidak di-fetch', async () => {
    const { fetchFn, calls } = fakeFetch('x'.repeat(100));
    const truncated = await executeApiRequest(
      { method: 'GET', url: 'https://example.com/' }, {}, fetchFn, { maxResponseChars: 10 },
    );
    expect(truncated.ok && truncated.response.bodyTruncated && truncated.response.body.length === 10).toBe(true);

    const getBody = await executeApiRequest({ method: 'GET', url: 'https://example.com/', body: 'x' }, {}, fetchFn);
    expect(getBody.ok).toBe(false);

    const before = calls.length;
    const blocked = await executeApiRequest({ method: 'GET', url: 'http://169.254.169.254/' }, {}, fetchFn);
    expect(blocked.ok).toBe(false);
    expect(calls.length).toBe(before);
  });

  it('kegagalan jaringan dan timeout dilaporkan, tidak throw', async () => {
    const failing: FetchLike = async () => { throw new Error('jaringan putus'); };
    const failed = await executeApiRequest({ method: 'GET', url: 'https://example.com/' }, {}, failing);
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.error).toContain('jaringan putus');

    const hanging: FetchLike = (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
    const timedOut = await executeApiRequest(
      { method: 'GET', url: 'https://example.com/', timeoutMs: 1000 }, {}, hanging,
    );
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) expect(timedOut.error).toContain('timeout');
  }, 10_000);

  it('riwayat menyembunyikan Authorization dan dibatasi', () => {
    expect(redactHeaders({ Authorization: 'Bearer abc', 'X-A': '1' }))
      .toEqual({ Authorization: '••• (disembunyikan)', 'X-A': '1' });
    const entry = makeHistoryEntry(
      { method: 'GET', url: 'https://example.com/', headers: { Authorization: 'Bearer abc', 'X-Api-Key': 'k' } },
      'https://example.com/',
      { status: 200, durationMs: 12 },
    );
    expect(JSON.stringify(entry)).not.toContain('Bearer abc');
    expect(entry.status).toBe(200);
    let history = addToHistory([], entry, 2);
    history = addToHistory(history, entry, 2);
    history = addToHistory(history, entry, 2);
    expect(history).toHaveLength(2);
  });
});
