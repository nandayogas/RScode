/**
 * In-browser language intelligence basics (Phase 4).
 *
 * Honest scope: this is NOT an LSP server and not a real compiler/type
 * checker. It is a small heuristic analyzer that runs entirely in the
 * webview: bracket/quote balance, JSON parse errors, duplicate-declaration
 * heuristics, TODO/FIXME markers, a regex-based symbol outline,
 * go-to-definition by symbol-name search across the project, and rename
 * with a preview. It can produce false positives/negatives on complex code.
 */

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  path: string;
  /** 1-based. */
  line: number;
  /** 1-based. */
  column: number;
  severity: DiagnosticSeverity;
  code: string;
  message: string;
}

export interface SymbolInfo {
  name: string;
  kind: 'function' | 'class' | 'variable' | 'interface' | 'type' | 'enum' | 'struct' | 'trait' | 'export';
  path: string;
  line: number;
  column: number;
  exported: boolean;
}

export type LanguageId = 'javascript' | 'typescript' | 'json' | 'css' | 'html' | 'rust' | 'python' | 'unknown';

export function languageForPath(path: string): LanguageId {
  const lower = path.toLowerCase();
  if (/\.(mjs|cjs|js|jsx)$/.test(lower)) return 'javascript';
  if (/\.(mts|cts|ts|tsx)$/.test(lower)) return 'typescript';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.css')) return 'css';
  if (/\.(html|htm)$/.test(lower)) return 'html';
  if (lower.endsWith('.rs')) return 'rust';
  if (lower.endsWith('.py')) return 'python';
  return 'unknown';
}

function lineColumn(content: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

/**
 * Replace string/comment contents with spaces (newlines preserved, length
 * preserved) so bracket/symbol scanning does not see inside them.
 * Heuristic only: regex literals and Rust lifetimes/char literals are
 * approximated.
 */
export function maskStringsAndComments(content: string, language: LanguageId): string {
  const out = content.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to && i < out.length; i += 1) {
      if (out[i] !== '\n') out[i] = ' ';
    }
  };
  let i = 0;
  while (i < content.length) {
    const ch = content[i] ?? '';
    const next = content[i + 1] ?? '';
    // Comments.
    if (language === 'python' && ch === '#') {
      const end = content.indexOf('\n', i);
      blank(i, end === -1 ? content.length : end);
      i = end === -1 ? content.length : end;
      continue;
    }
    if (language !== 'python' && language !== 'html' && ch === '/' && next === '/') {
      const end = content.indexOf('\n', i);
      blank(i, end === -1 ? content.length : end);
      i = end === -1 ? content.length : end;
      continue;
    }
    if (language !== 'python' && language !== 'html' && ch === '/' && next === '*') {
      const close = content.indexOf('*/', i + 2);
      const end = close === -1 ? content.length : close + 2;
      blank(i, end);
      i = end;
      continue;
    }
    if (language === 'html' && content.startsWith('<!--', i)) {
      const close = content.indexOf('-->', i + 4);
      const end = close === -1 ? content.length : close + 3;
      blank(i, end);
      i = end;
      continue;
    }
    // Python triple-quoted strings.
    if (language === 'python' && (content.startsWith('"""', i) || content.startsWith("'''", i))) {
      const quote = content.slice(i, i + 3);
      const close = content.indexOf(quote, i + 3);
      const end = close === -1 ? content.length : close + 3;
      blank(i, end);
      i = end;
      continue;
    }
    // Quoted strings. Rust single quotes are lifetimes/chars: skip masking.
    const isQuote = ch === '"' || ch === '`' || (ch === "'" && language !== 'rust');
    if (isQuote && language !== 'html') {
      let j = i + 1;
      while (j < content.length) {
        const c = content[j] ?? '';
        if (c === '\\') {
          j += 2;
          continue;
        }
        if (c === ch) {
          j += 1;
          break;
        }
        if (c === '\n' && ch !== '`') break; // unterminated: stop at line end
        j += 1;
      }
      blank(i, j);
      i = j;
      continue;
    }
    i += 1;
  }
  return out.join('');
}

const OPEN_TO_CLOSE: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
const CLOSE_TO_OPEN: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

function bracketDiagnostics(path: string, content: string, language: LanguageId): Diagnostic[] {
  const masked = maskStringsAndComments(content, language);
  const diagnostics: Diagnostic[] = [];
  const stack: Array<{ ch: string; index: number }> = [];
  for (let i = 0; i < masked.length; i += 1) {
    const ch = masked[i] ?? '';
    if (OPEN_TO_CLOSE[ch]) {
      stack.push({ ch, index: i });
    } else if (CLOSE_TO_OPEN[ch]) {
      const top = stack[stack.length - 1];
      if (!top) {
        const pos = lineColumn(content, i);
        diagnostics.push({
          path, ...pos, severity: 'error', code: 'unmatched-close',
          message: `Kurung tutup "${ch}" tanpa pasangan buka.`,
        });
      } else if (top.ch !== CLOSE_TO_OPEN[ch]) {
        const pos = lineColumn(content, i);
        const openPos = lineColumn(content, top.index);
        diagnostics.push({
          path, ...pos, severity: 'error', code: 'mismatched-bracket',
          message: `Kurung "${ch}" tidak cocok dengan "${top.ch}" yang dibuka di baris ${openPos.line}.`,
        });
        stack.pop();
      } else {
        stack.pop();
      }
    }
    if (diagnostics.length >= 50) break;
  }
  for (const open of stack.slice(0, 20)) {
    const pos = lineColumn(content, open.index);
    diagnostics.push({
      path, ...pos, severity: 'error', code: 'unclosed-bracket',
      message: `Kurung "${open.ch}" tidak ditutup (diharapkan "${OPEN_TO_CLOSE[open.ch]}").`,
    });
  }
  return diagnostics;
}

function quoteDiagnostics(path: string, content: string, language: LanguageId): Diagnostic[] {
  if (language === 'rust' || language === 'html' || language === 'json' || language === 'unknown') return [];
  const diagnostics: Diagnostic[] = [];
  const lines = content.split('\n');
  // Track template literals / python triple quotes across lines crudely.
  let inTemplate = false;
  let templateStart = 1;
  lines.forEach((lineText, lineIndex) => {
    const line = lineIndex + 1;
    if (language === 'python' && (lineText.includes('"""') || lineText.includes("'''"))) return;
    let quote: string | null = inTemplate ? '`' : null;
    let quoteColumn = 1;
    for (let i = 0; i < lineText.length; i += 1) {
      const ch = lineText[i] ?? '';
      if (quote) {
        if (ch === '\\') i += 1;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === '/' && lineText[i + 1] === '/' && language !== 'python') break;
      if (ch === '#' && language === 'python') break;
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        quoteColumn = i + 1;
        if (ch === '`') templateStart = line;
      }
    }
    if (quote === '`') {
      inTemplate = true;
    } else {
      inTemplate = false;
      if (quote) {
        diagnostics.push({
          path, line, column: quoteColumn, severity: 'error', code: 'unterminated-string',
          message: `String dengan kutip ${quote} tidak ditutup di baris ini.`,
        });
      }
    }
  });
  if (inTemplate) {
    diagnostics.push({
      path, line: templateStart, column: 1, severity: 'error', code: 'unterminated-string',
      message: 'Template literal (backtick) tidak ditutup.',
    });
  }
  return diagnostics;
}

/** Minimal JSON recursive-descent scan used only to locate a parse error. */
function jsonErrorIndex(content: string): number {
  let i = 0;
  const skipWs = () => { while (i < content.length && /\s/.test(content[i] ?? '')) i += 1; };
  const parseString = (): boolean => {
    if (content[i] !== '"') return false;
    i += 1;
    while (i < content.length) {
      const ch = content[i] ?? '';
      if (ch === '\\') { i += 2; continue; }
      if (ch === '"') { i += 1; return true; }
      if (ch === '\n') return false;
      i += 1;
    }
    return false;
  };
  const parseValue = (): boolean => {
    skipWs();
    const ch = content[i] ?? '';
    if (ch === '{') {
      i += 1;
      skipWs();
      if (content[i] === '}') { i += 1; return true; }
      for (;;) {
        skipWs();
        if (!parseString()) return false;
        skipWs();
        if (content[i] !== ':') return false;
        i += 1;
        if (!parseValue()) return false;
        skipWs();
        if (content[i] === ',') { i += 1; continue; }
        if (content[i] === '}') { i += 1; return true; }
        return false;
      }
    }
    if (ch === '[') {
      i += 1;
      skipWs();
      if (content[i] === ']') { i += 1; return true; }
      for (;;) {
        if (!parseValue()) return false;
        skipWs();
        if (content[i] === ',') { i += 1; continue; }
        if (content[i] === ']') { i += 1; return true; }
        return false;
      }
    }
    if (ch === '"') return parseString();
    const rest = content.slice(i);
    const literal = /^(true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(rest);
    if (literal) { i += literal[0].length; return true; }
    return false;
  };
  if (!parseValue()) return Math.min(i, content.length);
  skipWs();
  return i < content.length ? i : 0;
}

function jsonDiagnostics(path: string, content: string): Diagnostic[] {
  if (!content.trim()) {
    return [{ path, line: 1, column: 1, severity: 'error', code: 'json-empty', message: 'File JSON kosong.' }];
  }
  try {
    JSON.parse(content) as unknown;
    return [];
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : String(caught);
    const positionMatch = /position (\d+)/i.exec(message);
    const index = positionMatch
      ? Math.min(Number(positionMatch[1]), content.length)
      : jsonErrorIndex(content);
    const pos = lineColumn(content, index);
    return [{
      path, ...pos, severity: 'error', code: 'json-parse',
      message: `JSON tidak valid: ${message}`,
    }];
  }
}

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function htmlDiagnostics(path: string, content: string): Diagnostic[] {
  const masked = maskStringsAndComments(content, 'html');
  const diagnostics: Diagnostic[] = [];
  const stack: Array<{ tag: string; index: number }> = [];
  const tagPattern = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(masked)) !== null) {
    const closing = match[1] === '/';
    const tag = (match[2] ?? '').toLowerCase();
    const selfClosing = match[4] === '/' || VOID_TAGS.has(tag);
    if (closing) {
      const top = stack[stack.length - 1];
      if (top && top.tag === tag) {
        stack.pop();
      } else {
        const pos = lineColumn(content, match.index);
        diagnostics.push({
          path, ...pos, severity: 'warning', code: 'html-mismatched-tag',
          message: top
            ? `Tag penutup </${tag}> tidak cocok dengan <${top.tag}> yang masih terbuka.`
            : `Tag penutup </${tag}> tanpa tag pembuka.`,
        });
        const found = stack.map((entry) => entry.tag).lastIndexOf(tag);
        if (found >= 0) stack.length = found;
      }
    } else if (!selfClosing) {
      stack.push({ tag, index: match.index });
    }
    if (diagnostics.length >= 50) break;
  }
  for (const open of stack.slice(0, 20)) {
    const pos = lineColumn(content, open.index);
    diagnostics.push({
      path, ...pos, severity: 'warning', code: 'html-unclosed-tag',
      message: `Tag <${open.tag}> tidak ditutup.`,
    });
  }
  return diagnostics;
}

interface SymbolPattern {
  kind: SymbolInfo['kind'];
  pattern: RegExp;
}

const SYMBOL_PATTERNS: Partial<Record<LanguageId, SymbolPattern[]>> = {
  javascript: [
    { kind: 'function', pattern: /^\s*(export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
    { kind: 'class', pattern: /^\s*(export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'variable', pattern: /^\s*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/ },
  ],
  typescript: [
    { kind: 'function', pattern: /^\s*(export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
    { kind: 'class', pattern: /^\s*(export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'interface', pattern: /^\s*(export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'type', pattern: /^\s*(export\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*=/ },
    { kind: 'enum', pattern: /^\s*(export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'variable', pattern: /^\s*(export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=/ },
  ],
  rust: [
    { kind: 'function', pattern: /^\s*(pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/ },
    { kind: 'struct', pattern: /^\s*(pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/ },
    { kind: 'enum', pattern: /^\s*(pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/ },
    { kind: 'trait', pattern: /^\s*(pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/ },
    { kind: 'type', pattern: /^\s*(pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_]\w*)\s*=/ },
  ],
  python: [
    { kind: 'function', pattern: /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/ },
    { kind: 'class', pattern: /^(\s*)class\s+([A-Za-z_]\w*)/ },
  ],
};

/** Regex-based symbol outline for one file (heuristic, not a real parser). */
export function outlineSymbols(path: string, content: string): SymbolInfo[] {
  const language = languageForPath(path);
  const patterns = SYMBOL_PATTERNS[language];
  if (!patterns) return [];
  const masked = maskStringsAndComments(content, language);
  const symbols: SymbolInfo[] = [];
  masked.split('\n').forEach((lineText, index) => {
    for (const { kind, pattern } of patterns) {
      const match = pattern.exec(lineText);
      if (match && match[2]) {
        symbols.push({
          name: match[2],
          kind,
          path,
          line: index + 1,
          column: lineText.indexOf(match[2]) + 1,
          exported: Boolean(match[1] && match[1].trim()),
        });
        break;
      }
    }
  });
  // export { a, b as c } statements (JS/TS).
  if (language === 'javascript' || language === 'typescript') {
    masked.split('\n').forEach((lineText, index) => {
      const match = /^\s*export\s*\{([^}]*)\}/.exec(lineText);
      if (!match) return;
      for (const part of (match[1] ?? '').split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0]?.trim() ?? '';
        if (/^[A-Za-z_$][\w$]*$/.test(name) && !symbols.some((s) => s.name === name && s.line === index + 1)) {
          symbols.push({ name, kind: 'export', path, line: index + 1, column: lineText.indexOf(name) + 1, exported: true });
        }
      }
    });
  }
  return symbols.sort((a, b) => a.line - b.line || a.column - b.column);
}

export function projectSymbols(files: Record<string, string>): SymbolInfo[] {
  return Object.keys(files).sort().flatMap((path) => outlineSymbols(path, files[path] ?? ''));
}

function duplicateDiagnostics(path: string, content: string): Diagnostic[] {
  const symbols = outlineSymbols(path, content);
  const seen = new Map<string, SymbolInfo>();
  const diagnostics: Diagnostic[] = [];
  for (const symbol of symbols) {
    if (symbol.kind === 'export') continue;
    const previous = seen.get(symbol.name);
    if (previous) {
      diagnostics.push({
        path, line: symbol.line, column: symbol.column, severity: 'warning', code: 'duplicate-declaration',
        message: `Deklarasi "${symbol.name}" duplikat (sebelumnya di baris ${previous.line}). Heuristik: bisa jadi shadowing/overload yang sah.`,
      });
    } else {
      seen.set(symbol.name, symbol);
    }
  }
  return diagnostics;
}

function todoDiagnostics(path: string, content: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  content.split('\n').forEach((lineText, index) => {
    const match = /\b(TODO|FIXME|XXX|HACK)\b[:\s]*(.*)/.exec(lineText);
    if (match) {
      diagnostics.push({
        path, line: index + 1, column: (match.index ?? 0) + 1, severity: 'info',
        code: (match[1] ?? 'todo').toLowerCase(),
        message: `${match[1]}${match[2] ? `: ${match[2].trim().slice(0, 120)}` : ''}`,
      });
    }
  });
  return diagnostics;
}

/** Analyze one file. Unknown languages only get TODO/FIXME markers. */
export function analyzeFile(path: string, content: string): Diagnostic[] {
  const language = languageForPath(path);
  const diagnostics: Diagnostic[] = [...todoDiagnostics(path, content)];
  if (language === 'json') {
    diagnostics.push(...jsonDiagnostics(path, content));
  } else if (language === 'html') {
    diagnostics.push(...htmlDiagnostics(path, content));
  } else if (language !== 'unknown') {
    diagnostics.push(...bracketDiagnostics(path, content, language));
    diagnostics.push(...quoteDiagnostics(path, content, language));
    diagnostics.push(...duplicateDiagnostics(path, content));
  }
  return diagnostics.sort((a, b) => a.line - b.line || a.column - b.column);
}

export function analyzeProject(files: Record<string, string>): Diagnostic[] {
  return Object.keys(files).sort().flatMap((path) => analyzeFile(path, files[path] ?? ''));
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function isValidIdentifier(name: string): boolean {
  return IDENTIFIER.test(name);
}

/**
 * Go-to-definition approximation: every declaration of `name` found by the
 * outline heuristic across the project. Not scope/type aware.
 */
export function findDefinitions(files: Record<string, string>, name: string): SymbolInfo[] {
  const clean = name.trim();
  if (!isValidIdentifier(clean)) return [];
  return projectSymbols(files).filter((symbol) => symbol.name === clean);
}

export type RenameResult =
  | { ok: true; files: Record<string, string>; perFile: Record<string, number>; total: number }
  | { ok: false; error: string };

function renameInContent(content: string, language: LanguageId, oldName: string, newName: string): { content: string; count: number } {
  const masked = maskStringsAndComments(content, language);
  const pattern = new RegExp(`\\b${oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
  let count = 0;
  let result = '';
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(masked)) !== null) {
    count += 1;
    result += content.slice(last, match.index) + newName;
    last = match.index + match[0].length;
  }
  result += content.slice(last);
  return { content: result, count };
}

/**
 * Rename preview: counts whole-word occurrences outside strings/comments.
 * The returned `files` is the would-be result; nothing is applied until the
 * caller adopts it (UI asks for confirmation first).
 */
export function previewRename(files: Record<string, string>, oldName: string, newName: string): RenameResult {
  const from = oldName.trim();
  const to = newName.trim();
  if (!isValidIdentifier(from)) return { ok: false, error: `Nama lama bukan identifier valid: ${oldName}` };
  if (!isValidIdentifier(to)) return { ok: false, error: `Nama baru bukan identifier valid: ${newName}` };
  if (from === to) return { ok: false, error: 'Nama baru sama dengan nama lama.' };
  const nextFiles: Record<string, string> = {};
  const perFile: Record<string, number> = {};
  let total = 0;
  for (const path of Object.keys(files).sort()) {
    const content = files[path] ?? '';
    const language = languageForPath(path);
    if (language === 'unknown' || language === 'json' || language === 'html' || language === 'css') {
      nextFiles[path] = content;
      continue;
    }
    const renamed = renameInContent(content, language, from, to);
    nextFiles[path] = renamed.content;
    if (renamed.count > 0) {
      perFile[path] = renamed.count;
      total += renamed.count;
    }
  }
  if (total === 0) return { ok: false, error: `Simbol "${from}" tidak ditemukan di file kode proyek.` };
  return { ok: true, files: nextFiles, perFile, total };
}
