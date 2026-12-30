import { useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeProject, findDefinitions, outlineSymbols, previewRename,
} from '../lib/diagnostics';
import {
  BLOCK_TYPES, addBlock, defaultPageModel, generateFiles, moveBlock,
  parseGeneratedHtml, removeBlock, updateBlock, type PageModel, type VisualBlock,
} from '../lib/visual';
import {
  addToHistory, executeApiRequest, makeHistoryEntry, parseEnvText, parseHeadersText,
  type ApiHistoryEntry, type ApiResponseResult, type HttpMethod,
} from '../lib/apiStudio';
import {
  createTable, dropTable, executeQuery, exportDatabaseJson, importDatabaseJson,
  loadDatabase, parseColumnSpec, saveDatabase, type CellValue, type LocalDatabase,
} from '../lib/database';
import {
  LOCAL_CATALOG, PLUGINS_KEY, buildPluginSrcdoc, handlePluginMessage, installPlugin,
  loadPluginStore, parseCatalog, removePlugin, setPluginEnabled, type PluginStore,
} from '../lib/plugins';
import { profileProject, scanProject } from '../lib/security';

export interface AdvancedPanelProps {
  files: Record<string, string>;
  activePath: string | null;
  onOpenFile: (path: string) => void;
  onApplyFiles: (nextFiles: Record<string, string>, message: string) => void;
  notify: (message: string) => void;
}

export function DiagnosticsPanel({ files, activePath, onOpenFile, onApplyFiles, notify }: AdvancedPanelProps) {
  const [ran, setRan] = useState(false);
  const [symbol, setSymbol] = useState('');
  const [newName, setNewName] = useState('');
  const [renameInfo, setRenameInfo] = useState('');
  const diagnostics = useMemo(() => (ran ? analyzeProject(files) : []), [ran, files]);
  const outline = useMemo(
    () => (activePath && files[activePath] !== undefined ? outlineSymbols(activePath, files[activePath]) : []),
    [activePath, files],
  );
  const definitions = useMemo(() => (symbol.trim() ? findDefinitions(files, symbol) : []), [files, symbol]);
  const counts = {
    error: diagnostics.filter((d) => d.severity === 'error').length,
    warning: diagnostics.filter((d) => d.severity === 'warning').length,
    info: diagnostics.filter((d) => d.severity === 'info').length,
  };

  function doRename() {
    const preview = previewRename(files, symbol, newName);
    if (!preview.ok) {
      setRenameInfo(preview.error);
      return;
    }
    const detail = Object.entries(preview.perFile).map(([path, count]) => `${path}: ${count}`).join(', ');
    setRenameInfo(`Preview: ${preview.total} kemunculan (${detail}). String/komentar tidak diubah.`);
    if (window.confirm(`Rename "${symbol}" → "${newName}"?\n${preview.total} kemunculan di: ${detail}`)) {
      onApplyFiles(preview.files, `Rename ${symbol} → ${newName}: ${preview.total} kemunculan diubah.`);
      setSymbol(newName);
      setNewName('');
    }
  }

  return (
    <section className="panel" aria-label="Diagnostics dan simbol">
      <h2>Diagnostics &amp; Simbol</h2>
      <p className="muted small">
        Analisis heuristik di browser (kurung/kutip, JSON, duplikat deklarasi, TODO/FIXME).
        Ini <strong>bukan LSP</strong> dan bukan type checker; bisa ada false positive/negative.
      </p>
      <button type="button" onClick={() => { setRan(true); notify('Analisis proyek selesai.'); }}>Analisis Proyek</button>
      {ran && (
        <p className="small">{counts.error} error · {counts.warning} peringatan · {counts.info} info</p>
      )}
      <ul className="result-list">
        {diagnostics.slice(0, 200).map((diagnostic, index) => (
          <li key={`${diagnostic.path}:${diagnostic.line}:${diagnostic.column}:${index}`}>
            <span className={`git-state diag-${diagnostic.severity}`}>{diagnostic.severity}</span>
            <button type="button" className="result-item" onClick={() => onOpenFile(diagnostic.path)}>
              <strong>{diagnostic.path}:{diagnostic.line}:{diagnostic.column}</strong>
              <span>{diagnostic.message}</span>
            </button>
          </li>
        ))}
      </ul>
      {ran && diagnostics.length === 0 && <p className="muted small">Tidak ada temuan heuristik.</p>}

      <h3>Outline {activePath ? `— ${activePath}` : ''}</h3>
      {outline.length === 0 && <p className="muted small">Tidak ada simbol terdeteksi di file aktif.</p>}
      <ul className="result-list">
        {outline.map((entry) => (
          <li key={`${entry.name}:${entry.line}`}>
            <button type="button" className="result-item" onClick={() => setSymbol(entry.name)}>
              <strong>{entry.kind} {entry.name}{entry.exported ? ' (export)' : ''}</strong>
              <span>baris {entry.line}</span>
            </button>
          </li>
        ))}
      </ul>

      <h3>Go-to-Definition &amp; Rename</h3>
      <label>Nama simbol
        <input value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="cth: hitung" />
      </label>
      {symbol.trim() && definitions.length === 0 && <p className="muted small">Definisi tidak ditemukan (heuristik outline).</p>}
      <ul className="result-list">
        {definitions.map((definition) => (
          <li key={`${definition.path}:${definition.line}`}>
            <button type="button" className="result-item" onClick={() => onOpenFile(definition.path)}>
              <strong>{definition.path}:{definition.line}</strong>
              <span>{definition.kind} {definition.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <label>Nama baru
        <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="cth: kalkulasi" />
      </label>
      <button type="button" className="secondary" onClick={doRename}>Preview &amp; Rename di Proyek</button>
      {renameInfo && <p className="small">{renameInfo}</p>}
    </section>
  );
}

export function VisualPanel({ files, onApplyFiles, notify }: AdvancedPanelProps) {
  const [model, setModel] = useState<PageModel>(defaultPageModel);
  const [selectedId, setSelectedId] = useState<string | null>(model.blocks[0]?.id ?? null);
  const [error, setError] = useState('');
  const selected = model.blocks.find((block) => block.id === selectedId) ?? null;
  const generated = useMemo(() => generateFiles(model), [model]);
  const previewDoc = generated.ok
    ? generated.value['index.html'].replace(
        '<link rel="stylesheet" href="style.css" />',
        `<style>${generated.value['style.css']}</style>`,
      ).replace('<script src="main.js"></script>', `<script>${generated.value['main.js']}</script>`)
    : '';

  function patchSelected(patch: Partial<VisualBlock>) {
    if (!selected) return;
    setModel((current) => updateBlock(current, selected.id, patch));
  }

  function applyToProject() {
    if (!generated.ok) {
      setError(generated.error);
      return;
    }
    const targets = ['visual/index.html', 'visual/style.css', 'visual/main.js'];
    const existing = targets.filter((path) => files[path] !== undefined);
    const warning = existing.length ? ` File berikut akan ditimpa: ${existing.join(', ')}.` : '';
    if (!window.confirm(`Terapkan hasil Visual Builder ke folder visual/?${warning}`)) return;
    onApplyFiles(
      {
        ...files,
        'visual/index.html': generated.value['index.html'],
        'visual/style.css': generated.value['style.css'],
        'visual/main.js': generated.value['main.js'],
      },
      'Visual Builder diterapkan ke visual/index.html, visual/style.css, visual/main.js.',
    );
    setError('');
  }

  function importFromProject() {
    const html = files['visual/index.html'];
    if (!html) {
      setError('visual/index.html belum ada di proyek. Terapkan dulu atau buat file itu.');
      return;
    }
    const parsed = parseGeneratedHtml(html, files['visual/style.css']);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setModel(parsed.value);
    setSelectedId(parsed.value.blocks[0]?.id ?? null);
    setError('');
    notify(`Sinkronisasi balik: ${parsed.value.blocks.length} blok dibaca dari visual/index.html (subset yang didukung).`);
  }

  return (
    <section className="panel" aria-label="Visual builder">
      <h2>Visual Builder</h2>
      <p className="muted small">
        Model blok → HTML/CSS/JS deterministik di folder <code>visual/</code>. Sinkronisasi balik
        hanya untuk subset elemen yang didukung, bukan HTML sembarang.
      </p>
      <label>Judul halaman
        <input value={model.title} onChange={(event) => setModel({ ...model, title: event.target.value })} />
      </label>
      <div className="row wrap">
        {BLOCK_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className="secondary compact-button"
            onClick={() => {
              const next = addBlock(model, type);
              setModel(next);
              setSelectedId(next.blocks[next.blocks.length - 1]?.id ?? null);
            }}
          >
            + {type}
          </button>
        ))}
      </div>
      <ul className="result-list">
        {model.blocks.map((block) => (
          <li key={block.id}>
            <button
              type="button"
              className={`result-item ${selectedId === block.id ? 'active-block' : ''}`}
              onClick={() => setSelectedId(block.id)}
            >
              <strong>{block.type} · {block.id}</strong>
              <span>{block.text ?? block.placeholder ?? block.alt ?? (block.items ?? []).join(', ')}</span>
            </button>
            <button type="button" className="secondary compact-button" aria-label={`Naikkan ${block.id}`} onClick={() => setModel(moveBlock(model, block.id, -1))}>↑</button>
            <button type="button" className="secondary compact-button" aria-label={`Turunkan ${block.id}`} onClick={() => setModel(moveBlock(model, block.id, 1))}>↓</button>
            <button type="button" className="secondary compact-button" aria-label={`Hapus ${block.id}`} onClick={() => setModel(removeBlock(model, block.id))}>×</button>
          </li>
        ))}
      </ul>

      {selected && (
        <div className="chat">
          <strong>Blok {selected.type} ({selected.id})</strong>
          {(selected.type === 'heading' || selected.type === 'text' || selected.type === 'button') && (
            <label>Teks
              <textarea rows={2} value={selected.text ?? ''} onChange={(event) => patchSelected({ text: event.target.value })} />
            </label>
          )}
          {selected.type === 'heading' && (
            <label>Level
              <select
                value={selected.level ?? 1}
                onChange={(event) => patchSelected({ level: Number(event.target.value) as 1 | 2 | 3 })}
              >
                <option value={1}>H1</option><option value={2}>H2</option><option value={3}>H3</option>
              </select>
            </label>
          )}
          {selected.type === 'image' && (
            <>
              <label>Sumber gambar (src)
                <input value={selected.src ?? ''} onChange={(event) => patchSelected({ src: event.target.value })} />
              </label>
              <label>Teks alternatif
                <input value={selected.alt ?? ''} onChange={(event) => patchSelected({ alt: event.target.value })} />
              </label>
            </>
          )}
          {selected.type === 'input' && (
            <label>Placeholder
              <input value={selected.placeholder ?? ''} onChange={(event) => patchSelected({ placeholder: event.target.value })} />
            </label>
          )}
          {selected.type === 'list' && (
            <label>Item (satu per baris)
              <textarea
                rows={4}
                value={(selected.items ?? []).join('\n')}
                onChange={(event) => patchSelected({ items: event.target.value.split('\n') })}
              />
            </label>
          )}
          <div className="grid-2">
            <label>Warna teks
              <input value={selected.styles?.color ?? ''} placeholder="#111827" onChange={(event) => patchSelected({ styles: { ...selected.styles, color: event.target.value || undefined } })} />
            </label>
            <label>Latar
              <input value={selected.styles?.background ?? ''} placeholder="#dbeafe" onChange={(event) => patchSelected({ styles: { ...selected.styles, background: event.target.value || undefined } })} />
            </label>
            <label>Ukuran font
              <input value={selected.styles?.fontSize ?? ''} placeholder="1.25rem" onChange={(event) => patchSelected({ styles: { ...selected.styles, fontSize: event.target.value || undefined } })} />
            </label>
            <label>Rata teks
              <select
                value={selected.styles?.textAlign ?? ''}
                onChange={(event) => patchSelected({
                  styles: {
                    ...selected.styles,
                    textAlign: event.target.value === '' ? undefined : event.target.value as 'left' | 'center' | 'right',
                  },
                })}
              >
                <option value="">(bawaan)</option><option value="left">Kiri</option>
                <option value="center">Tengah</option><option value="right">Kanan</option>
              </select>
            </label>
            <label>Padding
              <input value={selected.styles?.padding ?? ''} placeholder="1rem" onChange={(event) => patchSelected({ styles: { ...selected.styles, padding: event.target.value || undefined } })} />
            </label>
            <label>Radius sudut
              <input value={selected.styles?.borderRadius ?? ''} placeholder="8px" onChange={(event) => patchSelected({ styles: { ...selected.styles, borderRadius: event.target.value || undefined } })} />
            </label>
          </div>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {!generated.ok && <p className="error" role="alert">{generated.error}</p>}
      <div className="row wrap">
        <button type="button" onClick={applyToProject}>Terapkan ke Proyek</button>
        <button type="button" className="secondary" onClick={importFromProject}>Baca Balik dari visual/</button>
      </div>
      <h3>Pratinjau</h3>
      <iframe title="Pratinjau visual builder" className="visual-preview" sandbox="allow-scripts" srcDoc={previewDoc} />
      {generated.ok && (
        <details>
          <summary>Kode hasil generate</summary>
          <pre className="diff-output">{generated.value['index.html']}</pre>
          <pre className="diff-output">{generated.value['style.css']}</pre>
        </details>
      )}
    </section>
  );
}

export function ApiStudioPanel({ notify }: AdvancedPanelProps) {
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('https://jsonplaceholder.typicode.com/todos/1');
  const [headersText, setHeadersText] = useState('Accept: application/json');
  const [body, setBody] = useState('');
  const [envText, setEnvText] = useState('# NAMA=nilai, dipakai sebagai {{NAMA}}');
  const [timeoutSec, setTimeoutSec] = useState(15);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<ApiResponseResult | null>(null);
  const [history, setHistory] = useState<ApiHistoryEntry[]>([]);

  async function send() {
    const parsedHeaders = parseHeadersText(headersText);
    if (!parsedHeaders.ok) { setError(parsedHeaders.error); return; }
    const parsedEnv = parseEnvText(envText);
    if (!parsedEnv.ok) { setError(parsedEnv.error); return; }
    const spec = { method, url, headers: parsedHeaders.headers, body, timeoutMs: timeoutSec * 1000 };
    setBusy(true);
    setError('');
    const result = await executeApiRequest(spec, parsedEnv.env, (target, init) => window.fetch(target, init));
    setBusy(false);
    if (result.ok) {
      setResponse(result.response);
      setHistory((current) => addToHistory(current, makeHistoryEntry(spec, result.requestUrl, {
        status: result.response.status, durationMs: result.response.durationMs,
      })));
      notify(`API: ${method} ${result.requestUrl} → ${result.response.status}`);
    } else {
      setResponse(null);
      setError(result.error);
      setHistory((current) => addToHistory(current, makeHistoryEntry(spec, url, { error: result.error })));
    }
  }

  return (
    <section className="panel" aria-label="API studio">
      <h2>API Studio</h2>
      <p className="muted small">
        Hanya HTTPS, atau HTTP ke localhost. Endpoint metadata cloud/IP privat diblokir.
        Variabel environment ditulis <code>{'{{NAMA}}'}</code>. Riwayat tidak menyimpan nilai Authorization.
        CORS server tujuan tetap berlaku; request nyata di perangkat <strong>BELUM DITES</strong>.
      </p>
      <div className="grid-2">
        <label>Method
          <select value={method} onChange={(event) => setMethod(event.target.value as HttpMethod)}>
            {(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as HttpMethod[]).map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>Timeout (detik)
          <input type="number" min={1} max={60} value={timeoutSec} onChange={(event) => setTimeoutSec(Number(event.target.value))} />
        </label>
      </div>
      <label>URL
        <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://api.example.com/v1" />
      </label>
      <label>Header (satu per baris, Nama: nilai)
        <textarea rows={3} value={headersText} onChange={(event) => setHeadersText(event.target.value)} />
      </label>
      <label>Body
        <textarea rows={4} value={body} onChange={(event) => setBody(event.target.value)} placeholder='{"nama":"kopi"}' />
      </label>
      <label>Environment (NAMA=nilai per baris)
        <textarea rows={3} value={envText} onChange={(event) => setEnvText(event.target.value)} />
      </label>
      <button type="button" disabled={busy} onClick={() => void send()}>{busy ? 'Mengirim…' : 'Kirim Request'}</button>
      {error && <p className="error" role="alert">{error}</p>}
      {response && (
        <div className="chat">
          <strong>{response.status} {response.statusText}</strong>
          <span className="muted small"> · {response.durationMs} ms{response.bodyTruncated ? ' · body dipotong' : ''}</span>
          <pre className="diff-output">{Object.entries(response.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
          <pre className="diff-output">{response.body || '(body kosong)'}</pre>
        </div>
      )}
      <h3>Riwayat (tanpa rahasia)</h3>
      {history.length === 0 && <p className="muted small">Belum ada request.</p>}
      <ul className="result-list">
        {history.map((entry, index) => (
          <li key={`${entry.at}:${index}`}>
            <span className="grow">
              <strong>{entry.method}</strong> {entry.url}<br />
              <small className="muted">
                {entry.status !== null ? `${entry.status} · ${entry.durationMs} ms` : entry.error}
                {' · '}{Object.entries(entry.headers).map(([k, v]) => `${k}: ${v}`).join('; ')}
              </small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DatabasePanel({ notify }: AdvancedPanelProps) {
  const [db, setDb] = useState<LocalDatabase>(() => loadDatabase(localStorage));
  const [tableName, setTableName] = useState('');
  const [columnSpec, setColumnSpec] = useState('nama:text, umur:number');
  const [sql, setSql] = useState('SELECT * FROM pengguna');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [resultColumns, setResultColumns] = useState<string[]>([]);
  const [resultRows, setResultRows] = useState<Array<Record<string, CellValue>>>([]);
  const [transferText, setTransferText] = useState('');

  useEffect(() => {
    if (!saveDatabase(localStorage, db)) setError('Gagal menyimpan database ke localStorage (penuh/tidak tersedia).');
  }, [db]);

  function runQuery() {
    const result = executeQuery(db, sql);
    if (!result.ok) {
      setError(result.error);
      setMessage('');
      return;
    }
    setError('');
    setDb(result.db);
    setResultColumns(result.columns);
    setResultRows(result.rows);
    setMessage(result.message);
  }

  function addTable() {
    const parsed = parseColumnSpec(columnSpec);
    if (!parsed.ok) { setError(parsed.error); return; }
    const created = createTable(db, tableName, parsed.columns);
    if (!created.ok) { setError(created.error); return; }
    setDb(created.db);
    setError('');
    setMessage(`Tabel ${tableName.trim()} dibuat.`);
    setTableName('');
  }

  return (
    <section className="panel" aria-label="Database lokal">
      <h2>Database Lokal</h2>
      <p className="muted small">
        Tabel bertipe tersimpan di localStorage dengan bahasa query mirip SQL
        (SELECT/WHERE/ORDER BY/LIMIT, INSERT, UPDATE, DELETE, CREATE TABLE).
        Ini <strong>bukan SQLite</strong>: tanpa JOIN, transaksi, atau indeks.
      </p>
      <h3>Tabel ({db.tables.length})</h3>
      {db.tables.length === 0 && <p className="muted small">Belum ada tabel.</p>}
      <ul className="result-list">
        {db.tables.map((table) => (
          <li key={table.name}>
            <button
              type="button"
              className="result-item"
              onClick={() => setSql(`SELECT * FROM ${table.name}`)}
            >
              <strong>{table.name}</strong>
              <span>{table.columns.map((c) => `${c.name}:${c.type}`).join(', ')} · {table.rows.length} baris</span>
            </button>
            <button
              type="button"
              className="secondary compact-button"
              onClick={() => {
                if (window.confirm(`Hapus tabel ${table.name} beserta ${table.rows.length} baris?`)) {
                  setDb(dropTable(db, table.name));
                  notify(`Tabel ${table.name} dihapus.`);
                }
              }}
            >
              Hapus
            </button>
          </li>
        ))}
      </ul>
      <label>Nama tabel baru
        <input value={tableName} onChange={(event) => setTableName(event.target.value)} placeholder="pengguna" />
      </label>
      <label>Kolom (nama:tipe, pisahkan koma)
        <input value={columnSpec} onChange={(event) => setColumnSpec(event.target.value)} />
      </label>
      <button type="button" className="secondary" onClick={addTable}>Buat Tabel</button>

      <label>Query
        <textarea rows={4} value={sql} onChange={(event) => setSql(event.target.value)} />
      </label>
      <button type="button" onClick={runQuery}>Jalankan Query</button>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="small">{message}</p>}
      {resultRows.length > 0 && (
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr>{resultColumns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
            <tbody>
              {resultRows.slice(0, 200).map((row, index) => (
                <tr key={index}>
                  {resultColumns.map((column) => (
                    <td key={column}>{row[column] === null || row[column] === undefined ? 'NULL' : String(row[column])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3>Impor / Ekspor JSON</h3>
      <textarea
        rows={4}
        value={transferText}
        onChange={(event) => setTransferText(event.target.value)}
        placeholder="Tempel JSON database di sini untuk impor"
        aria-label="JSON database untuk impor ekspor"
      />
      <div className="row wrap">
        <button type="button" className="secondary" onClick={() => setTransferText(exportDatabaseJson(db))}>Ekspor ke Kotak Teks</button>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            const imported = importDatabaseJson(transferText);
            if (!imported.ok) { setError(imported.error); return; }
            if (!window.confirm('Impor akan mengganti seluruh database lokal saat ini. Lanjut?')) return;
            setDb(imported.db);
            setError('');
            setMessage('Database diimpor.');
          }}
        >
          Impor dari Kotak Teks
        </button>
      </div>
    </section>
  );
}

export function PluginsPanel({ files, notify }: AdvancedPanelProps) {
  const [store, setStore] = useState<PluginStore>(() => loadPluginStore(localStorage));
  const [catalogText, setCatalogText] = useState('');
  const [error, setError] = useState('');
  const [runningId, setRunningId] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const running = runningId ? store[runningId] : undefined;
  const fileNames = useMemo(() => Object.keys(files).sort(), [files]);

  useEffect(() => {
    try {
      localStorage.setItem(PLUGINS_KEY, JSON.stringify(store));
    } catch {
      setError('Gagal menyimpan plugin ke localStorage.');
    }
  }, [store]);

  useEffect(() => {
    if (!running || !running.enabled) return;
    function onMessage(event: MessageEvent) {
      const frame = iframeRef.current;
      const result = handlePluginMessage({
        data: event.data,
        // Sandboxed iframe has opaque origin; identity of source is the gate.
        sourceVerified: Boolean(frame && event.source === frame.contentWindow),
        grantedPermissions: running?.manifest.permissions ?? [],
        fileNames,
      });
      if (result.ok && result.notifyMessage) notify(`Plugin ${running?.manifest.name}: ${result.notifyMessage}`);
      if (result.response && frame?.contentWindow) {
        frame.contentWindow.postMessage(result.response, '*');
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [running, fileNames, notify]);

  function applyResult(result: { ok: true; value: PluginStore } | { ok: false; error: string }, message: string) {
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setStore(result.value);
    setError('');
    notify(message);
  }

  function installFromCatalogText() {
    const catalog = parseCatalog(catalogText);
    if (!catalog.ok) { setError(catalog.error); return; }
    let next = store;
    for (const plugin of catalog.value) {
      const installed = installPlugin(next, plugin);
      if (!installed.ok) { setError(installed.error); return; }
      next = installed.value;
    }
    setStore(next);
    setError('');
    notify(`${catalog.value.length} plugin dipasang dari katalog JSON lokal.`);
  }

  return (
    <section className="panel" aria-label="Plugin">
      <h2>Plugin</h2>
      <p className="muted small">
        Plugin berjalan di iframe <code>sandbox="allow-scripts"</code> tanpa allow-same-origin dan
        hanya bisa memakai bridge sesuai izin yang disetujui (read-file-names, notify).
        Bukan runtime WebAssembly dan belum ada marketplace; perilaku iframe di perangkat Android <strong>BELUM DITES</strong>.
      </p>
      <h3>Katalog Lokal</h3>
      {LOCAL_CATALOG.map((plugin) => (
        <article key={plugin.manifest.id} className="chat">
          <strong>{plugin.manifest.name}</strong> <span className="muted small">v{plugin.manifest.version}</span>
          <p className="small muted">{plugin.manifest.description}</p>
          <p className="small">Izin diminta: {plugin.manifest.permissions.join(', ') || '(tidak ada)'}</p>
          <button
            type="button"
            onClick={() => {
              if (!window.confirm(`Pasang plugin "${plugin.manifest.name}" dengan izin: ${plugin.manifest.permissions.join(', ') || 'tidak ada'}?`)) return;
              applyResult(installPlugin(store, plugin), `Plugin ${plugin.manifest.name} dipasang.`);
            }}
          >
            {store[plugin.manifest.id] ? 'Pasang Ulang' : 'Pasang'}
          </button>
        </article>
      ))}
      <label>Katalog JSON lokal (array {'{manifest, code}'})
        <textarea rows={3} value={catalogText} onChange={(event) => setCatalogText(event.target.value)} />
      </label>
      <button type="button" className="secondary" onClick={installFromCatalogText}>Pasang dari JSON</button>

      <h3>Terpasang ({Object.keys(store).length})</h3>
      {Object.keys(store).length === 0 && <p className="muted small">Belum ada plugin terpasang.</p>}
      <ul className="result-list">
        {Object.values(store).map((plugin) => (
          <li key={plugin.manifest.id}>
            <span className="grow">
              <strong>{plugin.manifest.name}</strong> v{plugin.manifest.version}<br />
              <small className="muted">{plugin.enabled ? 'aktif' : 'nonaktif'} · izin: {plugin.manifest.permissions.join(', ') || '(tidak ada)'}</small>
            </span>
            <button
              type="button"
              className="secondary compact-button"
              onClick={() => applyResult(
                setPluginEnabled(store, plugin.manifest.id, !plugin.enabled),
                `Plugin ${plugin.manifest.name} ${plugin.enabled ? 'dinonaktifkan' : 'diaktifkan'}.`,
              )}
            >
              {plugin.enabled ? 'Nonaktifkan' : 'Aktifkan'}
            </button>
            <button
              type="button"
              className="compact-button"
              disabled={!plugin.enabled}
              onClick={() => setRunningId(runningId === plugin.manifest.id ? null : plugin.manifest.id)}
            >
              {runningId === plugin.manifest.id ? 'Tutup' : 'Jalankan'}
            </button>
            <button
              type="button"
              className="secondary compact-button"
              onClick={() => {
                if (runningId === plugin.manifest.id) setRunningId(null);
                applyResult(removePlugin(store, plugin.manifest.id), `Plugin ${plugin.manifest.name} dihapus.`);
              }}
            >
              Hapus
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
      {running && running.enabled && (
        <>
          <h3>Menjalankan: {running.manifest.name}</h3>
          <iframe
            ref={iframeRef}
            key={running.manifest.id}
            title={`Plugin ${running.manifest.name}`}
            className="plugin-frame"
            sandbox="allow-scripts"
            srcDoc={buildPluginSrcdoc(running)}
          />
        </>
      )}
    </section>
  );
}

export function SecurityPanel({ files, onOpenFile }: AdvancedPanelProps) {
  const [ran, setRan] = useState(false);
  const findings = useMemo(() => (ran ? scanProject(files) : []), [ran, files]);
  const profile = useMemo(() => (ran ? profileProject(files) : null), [ran, files]);

  return (
    <section className="panel" aria-label="Security scanner dan profiler">
      <h2>Keamanan &amp; Performa</h2>
      <p className="muted small">
        Pemindaian pola (secret tertulis langsung — nilai selalu disembunyikan — eval/innerHTML,
        URL http) dan profil statis ukuran file. Heuristik, bukan jaminan keamanan.
      </p>
      <button type="button" onClick={() => setRan(true)}>Pindai Proyek</button>
      {ran && findings.length === 0 && <p className="small">Tidak ada temuan pola keamanan.</p>}
      <ul className="result-list">
        {findings.slice(0, 200).map((finding, index) => (
          <li key={`${finding.path}:${finding.line}:${index}`}>
            <span className={`git-state sev-${finding.severity}`}>{finding.severity}</span>
            <button type="button" className="result-item" onClick={() => onOpenFile(finding.path)}>
              <strong>{finding.path}:{finding.line}:{finding.column} · {finding.category}</strong>
              <span>{finding.message}</span>
              <span>{finding.evidence}</span>
            </button>
          </li>
        ))}
      </ul>
      {profile && (
        <>
          <h3>Profil Proyek</h3>
          <p className="small">
            {profile.fileCount} file · {profile.totalBytes} byte · {profile.totalLines} baris ·
            estimasi bundle web {profile.bundleBytes} byte (gzip ±{profile.bundleGzipEstimate} byte)
          </p>
          <h3>File Terbesar</h3>
          <ul className="result-list">
            {profile.largestFiles.map((file) => (
              <li key={file.path}>
                <button type="button" className="result-item" onClick={() => onOpenFile(file.path)}>
                  <strong>{file.path}</strong>
                  <span>{file.bytes} byte · {file.lines} baris · baris terpanjang {file.longestLine}</span>
                </button>
              </li>
            ))}
          </ul>
          <h3>Per Ekstensi</h3>
          <p className="small">
            {profile.byExtension.map((entry) => `${entry.extension}: ${entry.files} file/${entry.bytes} B`).join(' · ')}
          </p>
          {profile.warnings.length > 0 && (
            <>
              <h3>Peringatan Performa</h3>
              <ul className="gate-list">
                {profile.warnings.map((warning) => <li key={warning}>{warning}</li>)}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}
