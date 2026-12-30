import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ELITE_TASK_TYPES,
  buildEliteSystemPrompt,
  getEliteWorkflow,
  isEliteTaskType,
  type EliteTaskType,
} from '../ai/eliteCoding';
import {
  PROVIDER_PRESETS,
  UsageTracker,
  chatCompletion,
  configFromPreset,
  isProviderReady,
  presetById,
  validateProviderConfig,
  type ProviderConfig,
  type UsageSnapshot,
} from '../ai/providers';
import {
  CONTEXT_DATA_NOTICE,
  buildCodebaseIndex,
  formatContextForPrompt,
  selectContext,
} from '../ai/context';
import {
  EDIT_PROPOSAL_INSTRUCTIONS,
  appendEditHistory,
  applyEditProposal,
  buildProposalDiffs,
  isValidEditHistory,
  parseEditProposal,
  rejectEditProposal,
  rollbackEdit,
  validateProposalAgainstFiles,
  type EditHistoryEntry,
  type EditProposal,
} from '../ai/edits';
import { buildDebugPlanPrompt, parseErrorTrace, summarizeAnalysis, type ErrorAnalysis } from '../ai/debug';

interface Message { role: 'user' | 'assistant'; content: string; meta?: string }

interface Props {
  projectName: string;
  files: Record<string, string>;
  activePath: string | null;
  /** Apply an approved AI edit / rollback result to project state (autosaved by App). */
  onApplyFiles: (nextFiles: Record<string, string>, message: string) => void;
}

type AiTab = 'chat' | 'edits' | 'debug';

const SESSION_KEYS = {
  providers: 'rscode.ai.providers.v1',
  taskType: 'rscode.ai.eliteTaskType',
  // Phase 1 single-provider keys, migrated once into the provider list.
  legacyApiKey: 'rscode.ai.apiKey',
  legacyBaseUrl: 'rscode.ai.baseUrl',
  legacyModel: 'rscode.ai.model',
} as const;
const HISTORY_KEY = 'rscode.ai.editHistory.v1';

function loadProviders(): ProviderConfig[] {
  try {
    const raw = sessionStorage.getItem(SESSION_KEYS.providers);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const providers = parsed.filter(
          (item): item is ProviderConfig =>
            Boolean(item) && typeof item === 'object'
            && typeof (item as ProviderConfig).id === 'string'
            && typeof (item as ProviderConfig).label === 'string'
            && typeof (item as ProviderConfig).baseUrl === 'string'
            && typeof (item as ProviderConfig).model === 'string'
            && typeof (item as ProviderConfig).apiKey === 'string',
        );
        if (providers.length > 0) return providers;
      }
    }
  } catch {
    // fall through to legacy/default
  }
  const legacyBaseUrl = sessionStorage.getItem(SESSION_KEYS.legacyBaseUrl);
  const legacyModel = sessionStorage.getItem(SESSION_KEYS.legacyModel);
  const legacyApiKey = sessionStorage.getItem(SESSION_KEYS.legacyApiKey);
  if (legacyBaseUrl || legacyModel || legacyApiKey) {
    return [{
      id: 'custom-1',
      label: 'Custom OpenAI-compatible',
      baseUrl: legacyBaseUrl ?? 'https://api.openai.com/v1',
      model: legacyModel ?? '',
      apiKey: legacyApiKey ?? '',
    }];
  }
  const preset = presetById('openai');
  return preset ? [configFromPreset(preset, '1')] : [];
}

function loadHistory(): EditHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return isValidEditHistory(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function AiPanel({ projectName, files, activePath, onApplyFiles }: Props) {
  const [tab, setTab] = useState<AiTab>('chat');
  const [providers, setProviders] = useState<ProviderConfig[]>(loadProviders);
  const [presetToAdd, setPresetToAdd] = useState('openrouter');
  const [taskType, setTaskType] = useState<EliteTaskType>(() => {
    const saved = sessionStorage.getItem(SESSION_KEYS.taskType);
    return isEliteTaskType(saved) ? saved : 'feature';
  });
  const [streaming, setStreaming] = useState(true);
  const [includeContext, setIncludeContext] = useState(true);
  const [contextBudget, setContextBudget] = useState(24_000);
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const usageTrackerRef = useRef(new UsageTracker());
  const workflow = useMemo(() => getEliteWorkflow(taskType), [taskType]);
  const taskTypeInfo = ELITE_TASK_TYPES.find((item) => item.id === taskType);
  const filePaths = useMemo(() => Object.keys(files).sort(), [files]);
  const index = useMemo(() => buildCodebaseIndex(files), [files]);
  const contextPreview = useMemo(
    () => (includeContext ? selectContext(index, files, prompt, { charBudget: contextBudget, activePath }) : null),
    [includeContext, index, files, prompt, contextBudget, activePath],
  );

  // Edits tab state
  const [proposalText, setProposalText] = useState('');
  const [proposal, setProposal] = useState<EditProposal | null>(null);
  const [approvedPaths, setApprovedPaths] = useState<string[]>([]);
  const [proposalIssues, setProposalIssues] = useState<string[]>([]);
  const [history, setHistory] = useState<EditHistoryEntry[]>(loadHistory);
  const [forceRollbackId, setForceRollbackId] = useState<string | null>(null);
  const proposalDiffs = useMemo(
    () => (proposal ? buildProposalDiffs(proposal, files) : []),
    [proposal, files],
  );
  const proposalValidation = useMemo(
    () => (proposal ? validateProposalAgainstFiles(proposal, files) : []),
    [proposal, files],
  );

  // Debug tab state
  const [errorText, setErrorText] = useState('');
  const [analysis, setAnalysis] = useState<ErrorAnalysis | null>(null);

  useEffect(() => {
    // API keys: sessionStorage only. Never localStorage, export, or logs.
    sessionStorage.setItem(SESSION_KEYS.providers, JSON.stringify(providers));
    sessionStorage.setItem(SESSION_KEYS.taskType, taskType);
  }, [providers, taskType]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      setError('Riwayat edit AI tidak bisa disimpan (penyimpanan lokal penuh). Rollback sesi ini tetap tersedia selama panel terbuka.');
    }
  }, [history]);

  function updateProvider(id: string, patch: Partial<ProviderConfig>) {
    setProviders((current) => current.map((provider) => (provider.id === id ? { ...provider, ...patch } : provider)));
  }

  function moveProvider(id: string, direction: -1 | 1) {
    setProviders((current) => {
      const at = current.findIndex((provider) => provider.id === id);
      const to = at + direction;
      if (at === -1 || to < 0 || to >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(at, 1);
      if (moved) next.splice(to, 0, moved);
      return next;
    });
  }

  function addProvider() {
    const preset = presetById(presetToAdd);
    if (!preset) return;
    setProviders((current) => [...current, configFromPreset(preset, String(Date.now()))]);
  }

  async function send() {
    const text = prompt.trim();
    if (!text || busy) return;
    const ready = providers.filter(isProviderReady);
    if (ready.length === 0) {
      setError('Isi base URL dan model minimal satu provider (https, atau http localhost). RScode tidak membuat jawaban AI palsu tanpa provider.');
      return;
    }
    setError('');
    setBusy(true);
    setPrompt('');
    const selection = includeContext
      ? selectContext(index, files, text, { charBudget: contextBudget, activePath })
      : null;
    const contextText = selection && selection.snippets.length > 0
      ? `\n\n${CONTEXT_DATA_NOTICE}\n${formatContextForPrompt(selection)}`
      : '';
    const userMessage: Message = { role: 'user', content: text };
    const historyMessages = messages.map((message) => ({ role: message.role, content: message.content }));
    setMessages([...messages, userMessage, { role: 'assistant', content: '' }]);
    const controller = new AbortController();
    abortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 120_000);
    try {
      const result = await chatCompletion({
        providers: ready,
        messages: [
          {
            role: 'system',
            content: `${buildEliteSystemPrompt(taskType, { projectName, activePath, filePaths })}\n\n${EDIT_PROPOSAL_INSTRUCTIONS}`,
          },
          ...historyMessages,
          { role: 'user', content: `${text}${contextText}` },
        ],
        signal: controller.signal,
        stream: streaming,
        usageTracker: usageTrackerRef.current,
        onDelta: (accumulated) => {
          setMessages((current) => {
            const next = [...current];
            const last = next[next.length - 1];
            if (last && last.role === 'assistant') next[next.length - 1] = { ...last, content: accumulated };
            return next;
          });
        },
      });
      setUsage(usageTrackerRef.current.snapshot());
      if (!result.ok) {
        setError(result.error);
        setMessages((current) => {
          const next = [...current];
          const last = next[next.length - 1];
          if (last && last.role === 'assistant' && !last.content) next.pop();
          return next;
        });
        return;
      }
      const fallbackNote = result.attempts.length > 1
        ? ` · fallback setelah ${result.attempts.length - 1} provider gagal`
        : '';
      const meta = `${result.label} · ${result.model}${result.streamed ? ' · streaming' : ''} · ${result.usage.totalTokens} token${result.usage.estimated ? ' (estimasi lokal)' : ''}${fallbackNote}`;
      setMessages((current) => {
        const next = [...current];
        const last = next[next.length - 1];
        if (last && last.role === 'assistant') next[next.length - 1] = { role: 'assistant', content: result.content, meta };
        return next;
      });
    } finally {
      window.clearTimeout(timeout);
      abortRef.current = null;
      setBusy(false);
    }
  }

  function loadProposalFromText(text: string) {
    const parsed = parseEditProposal(text);
    if (!parsed.ok) {
      setProposal(null);
      setProposalIssues(parsed.issues);
      return;
    }
    setProposal(parsed.proposal);
    setApprovedPaths(parsed.proposal.changes.map((change) => change.path));
    setProposalIssues([]);
  }

  function applyApproved() {
    if (!proposal) return;
    const result = applyEditProposal(files, proposal, approvedPaths);
    if (!result.ok) {
      setProposalIssues(result.issues);
      return;
    }
    setHistory((current) => appendEditHistory(current, result.entry));
    onApplyFiles(result.files, `Edit AI diterapkan: ${result.entry.applied.map((item) => `${item.action} ${item.path}`).join(', ')}`);
    setProposal(null);
    setProposalText('');
    setProposalIssues([]);
  }

  function rejectProposal() {
    if (!proposal) return;
    setHistory((current) => appendEditHistory(current, rejectEditProposal(proposal)));
    setProposal(null);
    setProposalText('');
    setProposalIssues([]);
  }

  function doRollback(entry: EditHistoryEntry, force: boolean) {
    const result = rollbackEdit(files, entry, { force });
    if (!result.ok) {
      setProposalIssues(result.issues);
      setForceRollbackId(entry.id);
      return;
    }
    setHistory((current) => current.map((item) => (item.id === entry.id ? result.entry : item)));
    setForceRollbackId(null);
    setProposalIssues([]);
    onApplyFiles(result.files, `Rollback edit AI: ${entry.summary || entry.id}`);
  }

  function analyzeError() {
    if (!errorText.trim()) {
      setAnalysis(null);
      return;
    }
    setAnalysis(parseErrorTrace(errorText));
  }

  function sendDebugToAi() {
    const current = analysis ?? parseErrorTrace(errorText);
    setAnalysis(current);
    setTaskType('bugfix');
    setPrompt(buildDebugPlanPrompt(current, { projectName, activePath, rawError: errorText }));
    setTab('chat');
  }

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant' && message.content);

  return (
    <section className="panel ai-panel" aria-label="AI">
      <h2>AI Coding Assistant — Phase 3 AI Engine</h2>
      <p className="muted">
        Multi-provider OpenAI-compatible dengan fallback berurutan, streaming, konteks codebase terbatas,
        edit multi-file dengan persetujuan, dan debug dari stack trace. API key hanya di sessionStorage tab ini:
        tidak di localStorage, tidak di ekspor proyek, tidak di log.
      </p>

      <h3>Provider (urutan = urutan fallback)</h3>
      {providers.map((provider, position) => {
        const errors = validateProviderConfig(provider);
        return (
          <article key={provider.id} className="chat provider-card">
            <div className="row wrap">
              <strong className="grow">{position + 1}. {provider.label}</strong>
              <button type="button" className="secondary compact-button" disabled={position === 0} onClick={() => moveProvider(provider.id, -1)}>↑</button>
              <button type="button" className="secondary compact-button" disabled={position === providers.length - 1} onClick={() => moveProvider(provider.id, 1)}>↓</button>
              <button type="button" className="secondary compact-button" disabled={providers.length === 1}
                onClick={() => setProviders((current) => current.filter((item) => item.id !== provider.id))}>Hapus</button>
            </div>
            <label>Base URL<input value={provider.baseUrl} onChange={(e) => updateProvider(provider.id, { baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" autoComplete="off" /></label>
            <label>Model<input value={provider.model} onChange={(e) => updateProvider(provider.id, { model: e.target.value })} placeholder="nama-model" autoComplete="off" /></label>
            <label>API key<input type="password" value={provider.apiKey} onChange={(e) => updateProvider(provider.id, { apiKey: e.target.value })} placeholder="sk-… (kosongkan hanya untuk provider lokal tanpa key)" autoComplete="off" /></label>
            {errors.length > 0 && <p className="muted small">Belum siap: {errors.join(' ')}</p>}
          </article>
        );
      })}
      <div className="row wrap">
        <select aria-label="Preset provider" value={presetToAdd} onChange={(e) => setPresetToAdd(e.target.value)}>
          {PROVIDER_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
        </select>
        <button type="button" className="secondary" onClick={addProvider}>+ Provider Fallback</button>
      </div>
      <p className="muted small">
        Fallback hanya untuk error retryable (429/5xx/jaringan). Error 400/401/403/404 berhenti dan dilaporkan,
        agar key/model yang salah tidak diam-diam menghabiskan provider cadangan.
      </p>

      <div className="row wrap">
        <label className="check"><input type="checkbox" checked={streaming} onChange={(e) => setStreaming(e.target.checked)} /> Streaming jawaban</label>
        <label className="check"><input type="checkbox" checked={includeContext} onChange={(e) => setIncludeContext(e.target.checked)} /> Sertakan konteks codebase</label>
      </div>
      <label>Budget konteks
        <select value={contextBudget} onChange={(e) => setContextBudget(Number(e.target.value))}>
          <option value={8000}>8.000 karakter</option>
          <option value={24000}>24.000 karakter</option>
          <option value={48000}>48.000 karakter</option>
        </select>
      </label>
      <p className="muted small">
        Index: {index.entries.length} file terindeks, {index.totalSymbols} simbol, {index.excluded.length} dikecualikan
        {index.excluded.length > 0 && ` (${index.excluded.map((item) => `${item.path}: ${item.reason}`).slice(0, 5).join('; ')})`}.
        File rahasia (.env/keystore), biner, dan file besar tidak pernah masuk konteks.
        {contextPreview && ` Untuk prompt saat ini: ${contextPreview.snippets.length} snippet, ~${contextPreview.totalChars} karakter.`}
      </p>
      {usage && usage.requests > 0 && (
        <p className="muted small">
          Usage sesi ini: {usage.requests} permintaan, {usage.totalTokens} token
          {usage.includesEstimates ? ' (termasuk estimasi lokal bila provider tidak melaporkan usage)' : ''}.
        </p>
      )}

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
      </div>

      <div className="row wrap ai-tabs" role="tablist" aria-label="Mode AI">
        {([['chat', 'Chat'], ['edits', 'Edit Multi-File'], ['debug', 'Debug Error']] as Array<[AiTab, string]>).map(([value, label]) => (
          <button key={value} type="button" role="tab" aria-selected={tab === value}
            className={tab === value ? '' : 'secondary'} onClick={() => setTab(value)}>{label}</button>
        ))}
      </div>

      {tab === 'chat' && (
        <>
          {!providers.some((provider) => provider.apiKey) && (
            <p className="notice">Belum ada API key. Isi konfigurasi provider di atas untuk mulai; tidak ada jawaban contoh yang disamarkan sebagai AI.</p>
          )}
          <div className="chat-log" aria-live="polite">
            {messages.map((message, index) => (
              <article key={index} className={`chat ${message.role}`}>
                <strong>{message.role === 'user' ? 'Kamu' : 'AI'}</strong>
                {message.meta && <small className="muted"> · {message.meta}</small>}
                <pre>{message.content || (busy ? '…' : '')}</pre>
              </article>
            ))}
          </div>
          <label>Prompt<textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4} placeholder="Jelaskan error ini / buatkan fungsi / ubah file…" /></label>
          <div className="row">
            <button type="button" onClick={() => void send()} disabled={busy}>{busy ? 'Mengirim…' : 'Kirim ke AI'}</button>
            {busy && <button type="button" className="secondary" onClick={() => abortRef.current?.abort()}>Batalkan</button>}
          </div>
          <p className="muted small">Minta perubahan file secara eksplisit agar AI menyertakan proposal JSON; tinjau dan setujui di tab Edit Multi-File. Tidak ada edit yang diterapkan otomatis.</p>
        </>
      )}

      {tab === 'edits' && (
        <>
          <p className="muted small">
            Tempel proposal JSON dari AI (atau impor dari jawaban AI terakhir), tinjau diff per file,
            centang yang disetujui, lalu terapkan. Apply bersifat atomik: satu perubahan invalid membatalkan semuanya.
          </p>
          <label>Proposal JSON
            <textarea value={proposalText} onChange={(e) => setProposalText(e.target.value)} rows={6}
              placeholder={'{"summary":"...","changes":[{"action":"modify","path":"src/app.ts","content":"isi lengkap"}]}'} />
          </label>
          <div className="row wrap">
            <button type="button" onClick={() => loadProposalFromText(proposalText)}>Tinjau Proposal</button>
            <button type="button" className="secondary" disabled={!lastAssistant}
              onClick={() => lastAssistant && loadProposalFromText(lastAssistant.content)}>
              Ambil dari Jawaban AI Terakhir
            </button>
          </div>
          {proposalIssues.length > 0 && (
            <div className="error" role="alert">{proposalIssues.map((issue) => <p key={issue}>{issue}</p>)}</div>
          )}
          {proposal && (
            <>
              <h3>{proposal.summary || 'Proposal edit AI'}</h3>
              {proposalValidation.length > 0 && (
                <div className="notice">{proposalValidation.map((issue) => <p key={issue}>{issue}</p>)}</div>
              )}
              {proposalDiffs.map((item) => (
                <article key={item.path} className="chat">
                  <label className="check">
                    <input type="checkbox" checked={approvedPaths.includes(item.path)}
                      onChange={(e) => setApprovedPaths((current) => e.target.checked
                        ? [...current, item.path]
                        : current.filter((path) => path !== item.path))} />
                    <span><strong>{item.action}</strong> {item.path}</span>
                  </label>
                  <pre className="diff-output">{item.diff || '(tidak ada diff)'}</pre>
                </article>
              ))}
              <div className="row wrap">
                <button type="button" onClick={applyApproved} disabled={approvedPaths.length === 0}>
                  Terapkan {approvedPaths.length} Perubahan Disetujui
                </button>
                <button type="button" className="secondary" onClick={rejectProposal}>Tolak Proposal</button>
              </div>
            </>
          )}
          <h3>Riwayat Edit AI</h3>
          {history.length === 0 && <p className="muted small">Belum ada edit AI yang diterapkan/ditolak. Riwayat (snapshot file proyek, tanpa API key) tersimpan lokal untuk rollback.</p>}
          <ul className="result-list">
            {history.map((entry) => (
              <li key={entry.id}>
                <span className="grow">
                  <strong>{entry.kind === 'applied' ? 'Diterapkan' : 'Ditolak'}</strong> {entry.summary || entry.id}
                  <br />
                  <small className="muted">
                    {new Date(entry.createdAt).toLocaleString('id-ID')}
                    {entry.applied.length > 0 && ` · ${entry.applied.map((item) => `${item.action} ${item.path}`).join(', ')}`}
                    {entry.rejectedPaths.length > 0 && ` · ditolak: ${entry.rejectedPaths.join(', ')}`}
                    {entry.rolledBackAt && ` · sudah rollback ${new Date(entry.rolledBackAt).toLocaleString('id-ID')}`}
                  </small>
                </span>
                {entry.kind === 'applied' && !entry.rolledBackAt && (
                  <button type="button" className="secondary compact-button"
                    onClick={() => doRollback(entry, forceRollbackId === entry.id)}>
                    {forceRollbackId === entry.id ? 'Rollback Paksa' : 'Rollback'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'debug' && (
        <>
          <p className="muted small">
            Tempel error/stack trace (JS/TS, Rust, Gradle/Kotlin). RScode mengurai file/baris/pesan dan menyusun
            rencana debug elite-coding. Tidak ada perintah yang dijalankan otomatis; menjalankan ulang tes/build
            selalu butuh persetujuanmu. Jangan tempel API key/password.
          </p>
          <label>Error / stack trace
            <textarea value={errorText} onChange={(e) => setErrorText(e.target.value)} rows={8}
              placeholder={'TypeError: ...\n    at fungsi (src/app.ts:10:5)'} />
          </label>
          <div className="row wrap">
            <button type="button" onClick={analyzeError} disabled={!errorText.trim()}>Analisis Error</button>
            <button type="button" className="secondary" onClick={sendDebugToAi} disabled={!errorText.trim()}>
              Susun Rencana Debug ke Prompt AI
            </button>
          </div>
          {analysis && (
            <article className="chat">
              <strong>{summarizeAnalysis(analysis)}</strong>
              {analysis.frames.length > 0 && (
                <ul className="result-list">
                  {analysis.frames.slice(0, 15).map((frame, frameIndex) => (
                    <li key={frameIndex}>
                      <span className="grow">
                        {frame.file}{frame.line !== null ? `:${frame.line}` : ''}{frame.column !== null ? `:${frame.column}` : ''}
                        {frame.functionName ? ` (${frame.functionName})` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {analysis.hints.map((hint) => <p key={hint} className="muted small">{hint}</p>)}
            </article>
          )}
        </>
      )}

      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
