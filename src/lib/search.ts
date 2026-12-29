/**
 * Search & replace across the virtual project files (Phase 2).
 * Pure module: no DOM, no storage. Original RScode implementation.
 */

export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}

export interface SearchMatch {
  path: string;
  /** 1-based line number. */
  line: number;
  /** 1-based column of match start. */
  column: number;
  /** 1-based column just past match end (same line unless match spans lines). */
  endColumn: number;
  /** Absolute character offset in the file content. */
  index: number;
  length: number;
  text: string;
  lineText: string;
}

export type SearchResult =
  | { ok: true; matches: SearchMatch[] }
  | { ok: false; error: string };

export type ReplaceResult =
  | { ok: true; files: Record<string, string>; totalReplacements: number; perFile: Record<string, number> }
  | { ok: false; error: string };

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Build the RegExp for a query, or return an error message (invalid regex etc.). */
export function buildSearchRegExp(query: string, options: SearchOptions = {}): { ok: true; regexp: RegExp } | { ok: false; error: string } {
  if (!query) return { ok: false, error: 'Kata pencarian tidak boleh kosong.' };
  const source = options.regex ? query : escapeRegExp(query);
  const wrapped = options.wholeWord ? `\\b(?:${source})\\b` : source;
  try {
    return { ok: true, regexp: new RegExp(wrapped, options.caseSensitive ? 'g' : 'gi') };
  } catch (caught) {
    return { ok: false, error: `Regex tidak valid: ${caught instanceof Error ? caught.message : String(caught)}` };
  }
}

function lineAndColumn(content: string, index: number): { line: number; column: number; lineText: string } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i += 1) {
    if (content[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  const lineEnd = content.indexOf('\n', lineStart);
  return {
    line,
    column: index - lineStart + 1,
    lineText: content.slice(lineStart, lineEnd === -1 ? content.length : lineEnd),
  };
}

export function findInFiles(
  files: Record<string, string>,
  query: string,
  options: SearchOptions = {},
): SearchResult {
  const built = buildSearchRegExp(query, options);
  if (!built.ok) return built;
  const matches: SearchMatch[] = [];
  for (const path of Object.keys(files).sort()) {
    const content = files[path] ?? '';
    const regexp = new RegExp(built.regexp.source, built.regexp.flags);
    let match: RegExpExecArray | null;
    while ((match = regexp.exec(content)) !== null) {
      const text = match[0];
      if (text.length === 0) {
        // Zero-length regex match (e.g. "a*"): advance to avoid an infinite loop, do not report.
        regexp.lastIndex += 1;
        continue;
      }
      const { line, column, lineText } = lineAndColumn(content, match.index);
      matches.push({
        path,
        line,
        column,
        endColumn: column + text.length,
        index: match.index,
        length: text.length,
        text,
        lineText,
      });
    }
  }
  return { ok: true, matches };
}

/** Expand $1..$9 / $& / $$ in a replacement for a regex match; literal mode returns as-is. */
function expandReplacement(replacement: string, match: RegExpExecArray, regexMode: boolean): string {
  if (!regexMode) return replacement;
  return replacement.replace(/\$(\$|&|[1-9])/g, (_whole, token: string) => {
    if (token === '$') return '$';
    if (token === '&') return match[0];
    return match[Number(token)] ?? '';
  });
}

function replaceInContent(
  content: string,
  regexp: RegExp,
  replacement: string,
  regexMode: boolean,
  onlyIndex: number | null,
): { content: string; count: number } {
  let result = '';
  let last = 0;
  let count = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(regexp.source, regexp.flags);
  while ((match = re.exec(content)) !== null) {
    if (match[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (onlyIndex !== null && match.index !== onlyIndex) continue;
    result += content.slice(last, match.index) + expandReplacement(replacement, match, regexMode);
    last = match.index + match[0].length;
    count += 1;
    if (onlyIndex !== null) break;
  }
  result += content.slice(last);
  return { content: result, count };
}

/** Replace every match in every file. Returns a new files record; input is not mutated. */
export function replaceAllInFiles(
  files: Record<string, string>,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): ReplaceResult {
  const built = buildSearchRegExp(query, options);
  if (!built.ok) return built;
  const next: Record<string, string> = { ...files };
  const perFile: Record<string, number> = {};
  let total = 0;
  for (const path of Object.keys(files)) {
    const { content, count } = replaceInContent(files[path] ?? '', built.regexp, replacement, !!options.regex, null);
    if (count > 0) {
      next[path] = content;
      perFile[path] = count;
      total += count;
    }
  }
  return { ok: true, files: next, totalReplacements: total, perFile };
}

/**
 * Replace exactly one previously found match (identified by path + absolute index).
 * The match is re-verified against current content, so a stale match fails
 * instead of corrupting the file.
 */
export function replaceOneInFiles(
  files: Record<string, string>,
  query: string,
  replacement: string,
  target: Pick<SearchMatch, 'path' | 'index'>,
  options: SearchOptions = {},
): ReplaceResult {
  const built = buildSearchRegExp(query, options);
  if (!built.ok) return built;
  const content = files[target.path];
  if (content === undefined) return { ok: false, error: `File tidak ditemukan: ${target.path}` };
  const { content: nextContent, count } = replaceInContent(content, built.regexp, replacement, !!options.regex, target.index);
  if (count === 0) return { ok: false, error: 'Kecocokan sudah berubah/tidak ditemukan lagi. Cari ulang.' };
  return {
    ok: true,
    files: { ...files, [target.path]: nextContent },
    totalReplacements: 1,
    perFile: { [target.path]: 1 },
  };
}
