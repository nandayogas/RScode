import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ELITE_TASK_TYPES,
  buildEliteSystemPrompt,
  getEliteWorkflow,
  isEliteTaskType,
  type EliteTaskType,
} from '../ai/eliteCoding';

interface Message { role: 'user' | 'assistant'; content: string }

interface Props {
  projectName: string;
  filePaths: string[];
  activePath: string | null;
  activeContent: string;
}

const SESSION_KEYS = {
  apiKey: 'rscode.ai.apiKey',
  baseUrl: 'rscode.ai.baseUrl',
  model: 'rscode.ai.model',
  taskType: 'rscode.ai.eliteTaskType',
} as const;

function endpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
}

export function AiPanel({ projectName, filePaths, activePath, activeContent }: Props) {
  const [baseUrl, setBaseUrl] = useState(() => sessionStorage.getItem(SESSION_KEYS.baseUrl) ?? 'https://api.openai.com/v1');
  const [model, setModel] = useState(() => sessionStorage.getItem(SESSION_KEYS.model) ?? '');
  const [apiKey, setApiKey] = useState(() => sessionStorage.getItem(SESSION_KEYS.apiKey) ?? '');
  const [taskType, setTaskType] = useState<EliteTaskType>(() => {
    const saved = sessionStorage.getItem(SESSION_KEYS.taskType);
    return isEliteTaskType(saved) ? saved : 'feature';
  });
  const [includeFile, setIncludeFile] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const workflow = useMemo(() => getEliteWorkflow(taskType), [taskType]);
  const taskTypeInfo = ELITE_TASK_TYPES.find((item) => item.id === taskType);

  useEffect(() => {
    sessionStorage.setItem(SESSION_KEYS.baseUrl, baseUrl);
    sessionStorage.setItem(SESSION_KEYS.model, model);
    sessionStorage.setItem(SESSION_KEYS.taskType, taskType);
    if (apiKey) sessionStorage.setItem(SESSION_KEYS.apiKey, apiKey);
    else sessionStorage.removeItem(SESSION_KEYS.apiKey);
  }, [apiKey, baseUrl, model, taskType]);

  async function send() {
    const text = prompt.trim();
    if (!text || busy) return;
    if (!apiKey.trim() || !model.trim() || !baseUrl.trim()) {
      setError('Isi Base URL, model, dan API key dulu. RScode tidak membuat jawaban AI palsu tanpa provider.');
      return;
    }
    setError('');
    setBusy(true);
    setPrompt('');
    const context = includeFile && activePath
      ? `\n\nFile aktif: ${activePath}\n\`\`\`\n${activeContent.slice(0, 12000)}\n\`\`\``
      : '';
    const nextMessages: Message[] = [...messages, { role: 'user', content: text }];
    setMessages(nextMessages);
    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(endpoint(baseUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey.trim()}` },
        body: JSON.stringify({
          model: model.trim(),
          messages: [
            {
              role: 'system',
              content: buildEliteSystemPrompt(taskType, {
                projectName,
                activePath: includeFile ? activePath : null,
                filePaths,
              }),
            },
            ...nextMessages.slice(0, -1),
            { role: 'user', content: `${text}${context}` },
          ],
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Provider mengembalikan HTTP ${response.status}. Periksa base URL, model, dan API key.`);
      const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content) throw new Error('Respons provider tidak berisi teks jawaban.');
      setMessages([...nextMessages, { role: 'assistant', content }]);
    } catch (caught) {
      const message = caught instanceof DOMException && caught.name === 'AbortError'
        ? 'Permintaan dibatalkan atau timeout 60 detik.'
        : caught instanceof Error ? caught.message : 'Permintaan AI gagal.';
      setError(message);
    } finally {
      window.clearTimeout(timeout);
      abortRef.current = null;
      setBusy(false);
    }
  }

  return (
    <section className="panel ai-panel" aria-label="AI">
      <h2>AI Coding Assistant</h2>
      <p className="muted">Provider OpenAI-compatible. API key hanya disimpan di sessionStorage tab ini, tidak di source code dan tidak di localStorage.</p>
      <label>Base URL<input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api.openai.com/v1" autoComplete="off" /></label>
      <label>Model<input value={model} onChange={(e) => setModel(e.target.value)} placeholder="nama-model" autoComplete="off" /></label>
      <label>API key<input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-…" autoComplete="off" /></label>
      <label className="check"><input type="checkbox" checked={includeFile} onChange={(e) => setIncludeFile(e.target.checked)} /> Sertakan file aktif sebagai konteks</label>
      <label>
        Tipe tugas elite-coding
        <select value={taskType} onChange={(e) => setTaskType(e.target.value as EliteTaskType)}>
          {ELITE_TASK_TYPES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      {taskTypeInfo && <p className="muted small">{taskTypeInfo.description}</p>}
      <div className="elite-box" aria-label="Workflow elite-coding RScode">
        <strong>Modul aktif</strong>
        <ul className="chip-list">
          {workflow.modules.map((module) => (
            <li key={module.id} title={module.focus}>{module.label}</li>
          ))}
        </ul>
        <strong>Gerbang evaluasi G1-G7</strong>
        <ol className="gate-list">
          {workflow.gates.map((gate) => (
            <li key={gate.id}><span>{gate.id} {gate.label}</span><small>{gate.check}</small></li>
          ))}
        </ol>
        <p className="muted small">
          System prompt elite-coding RScode untuk tipe tugas ini dikirim ke provider bersama konteks proyek.
          AI wajib baca sebelum menulis, memberi kode lengkap, memverifikasi sukses/gagal/edge, dan menulis BELUM DITES bila belum benar-benar diuji.
        </p>
      </div>
      {!apiKey && <p className="notice">Belum terhubung ke provider AI. Isi konfigurasi di atas untuk mulai; tidak ada jawaban contoh yang disamarkan sebagai AI.</p>}
      <div className="chat-log" aria-live="polite">
        {messages.map((message, index) => (
          <article key={index} className={`chat ${message.role}`}><strong>{message.role === 'user' ? 'Kamu' : 'AI'}</strong><pre>{message.content}</pre></article>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <label>Prompt<textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder="Jelaskan error ini / buatkan fungsi…" /></label>
      <div className="row">
        <button type="button" onClick={() => void send()} disabled={busy}>{busy ? 'Mengirim…' : 'Kirim ke AI'}</button>
        {busy && <button type="button" className="secondary" onClick={() => abortRef.current?.abort()}>Batalkan</button>}
      </div>
    </section>
  );
}
