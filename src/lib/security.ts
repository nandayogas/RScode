/**
 * Security scanner + performance profiler basics (Phase 4).
 *
 * Honest scope: pattern-based heuristics over project files. It finds
 * common mistakes (hardcoded secrets, eval/innerHTML, plain-http URLs);
 * it is not a SAST tool and cannot prove code is safe. Secret values are
 * always redacted in findings. The profiler reports sizes/line counts and
 * a rough bundle estimate; it does not run the code.
 */

export type FindingSeverity = 'high' | 'medium' | 'low' | 'info';

export interface SecurityFinding {
  path: string;
  line: number;
  column: number;
  severity: FindingSeverity;
  category: string;
  message: string;
  /** Redacted evidence snippet. Never contains the secret value. */
  evidence: string;
}

const MAX_FINDINGS = 500;
const MAX_SCAN_CHARS_PER_FILE = 500_000;

interface PatternRule {
  category: string;
  severity: FindingSeverity;
  pattern: RegExp;
  message: string;
  /** Build redacted evidence from the match. */
  evidence: (match: RegExpExecArray) => string;
}

function redactValue(value: string): string {
  if (value.length <= 4) return '••••';
  return `${value.slice(0, 2)}••••${value.slice(-2)} (${value.length} karakter, disembunyikan)`;
}

const RULES: PatternRule[] = [
  {
    category: 'hardcoded-secret',
    severity: 'high',
    pattern: /\bAKIA[0-9A-Z]{16}\b/g,
    message: 'Kemungkinan AWS Access Key ID tertulis langsung di kode.',
    evidence: (m) => redactValue(m[0]),
  },
  {
    category: 'hardcoded-secret',
    severity: 'high',
    pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g,
    message: 'Kemungkinan token GitHub tertulis langsung di kode.',
    evidence: (m) => redactValue(m[0]),
  },
  {
    category: 'hardcoded-secret',
    severity: 'high',
    pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g,
    message: 'Kemungkinan API key (sk-…) tertulis langsung di kode.',
    evidence: (m) => redactValue(m[0]),
  },
  {
    category: 'hardcoded-secret',
    severity: 'high',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
    message: 'Private key tertanam di file proyek. Jangan pernah commit/sebar.',
    evidence: () => '-----BEGIN … PRIVATE KEY----- (isi disembunyikan)',
  },
  {
    category: 'hardcoded-secret',
    severity: 'medium',
    pattern: /\b(api[_-]?key|secret|password|passwd|token|auth)\b\s*[:=]\s*['"`]([^'"`\s]{8,})['"`]/gi,
    message: 'Nilai mirip rahasia ditetapkan langsung di kode. Pindahkan ke penyimpanan aman/environment.',
    evidence: (m) => `${m[1]} = ${redactValue(m[2] ?? '')}`,
  },
  {
    category: 'dangerous-eval',
    severity: 'high',
    pattern: /\beval\s*\(/g,
    message: 'eval() menjalankan teks sebagai kode; rawan injeksi.',
    evidence: () => 'eval(…)',
  },
  {
    category: 'dangerous-eval',
    severity: 'high',
    pattern: /\bnew\s+Function\s*\(/g,
    message: 'new Function() setara eval; rawan injeksi.',
    evidence: () => 'new Function(…)',
  },
  {
    category: 'xss-sink',
    severity: 'medium',
    pattern: /\.innerHTML\s*=/g,
    message: 'Penetapan innerHTML dapat menjadi celah XSS bila datanya dari pengguna.',
    evidence: () => '.innerHTML = …',
  },
  {
    category: 'xss-sink',
    severity: 'medium',
    pattern: /\bdocument\.write\s*\(/g,
    message: 'document.write rawan XSS dan memblokir parsing.',
    evidence: () => 'document.write(…)',
  },
  {
    category: 'xss-sink',
    severity: 'medium',
    pattern: /\bdangerouslySetInnerHTML\b/g,
    message: 'dangerouslySetInnerHTML melewati escaping React; pastikan datanya tersanitasi.',
    evidence: () => 'dangerouslySetInnerHTML',
  },
  {
    category: 'insecure-http',
    severity: 'low',
    pattern: /http:\/\/(?!localhost\b|127\.0\.0\.1\b|\[::1\]|www\.w3\.org\b|schemas\.android\.com\b)[A-Za-z0-9.-]+/g,
    message: 'URL http:// tanpa enkripsi; gunakan https://.',
    evidence: (m) => m[0].slice(0, 80),
  },
  {
    category: 'todo',
    severity: 'info',
    pattern: /\b(TODO|FIXME)\b[:\s]*([^\n]{0,80})/g,
    message: 'Penanda TODO/FIXME belum selesai.',
    evidence: (m) => `${m[1]}${m[2] ? `: ${m[2].trim()}` : ''}`.slice(0, 100),
  },
];

function lineColumn(content: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i += 1) {
    if (content[i] === '\n') {
      line += 1;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|pdf|zip|apk|jks|keystore|woff2?|ttf|mp3|mp4)$/i;

/** Scan project files. Findings are sorted by severity, then path/line. */
export function scanProject(files: Record<string, string>): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  for (const path of Object.keys(files).sort()) {
    if (BINARY_EXT.test(path)) continue;
    const content = (files[path] ?? '').slice(0, MAX_SCAN_CHARS_PER_FILE);
    if (content.includes('\u0000')) continue;
    for (const rule of RULES) {
      const pattern = new RegExp(rule.pattern.source, rule.pattern.flags);
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(content)) !== null) {
        const pos = lineColumn(content, match.index);
        findings.push({
          path, ...pos, severity: rule.severity, category: rule.category,
          message: rule.message, evidence: rule.evidence(match),
        });
        if (findings.length >= MAX_FINDINGS) break;
        if (match[0].length === 0) pattern.lastIndex += 1;
      }
      if (findings.length >= MAX_FINDINGS) break;
    }
    if (findings.length >= MAX_FINDINGS) break;
  }
  const rank: Record<FindingSeverity, number> = { high: 0, medium: 1, low: 2, info: 3 };
  return findings.sort((a, b) =>
    rank[a.severity] - rank[b.severity] || a.path.localeCompare(b.path) || a.line - b.line);
}

/**
 * Slow-regex guard heuristic: nested quantifiers like (a+)+ or (.*)* are a
 * classic catastrophic-backtracking shape. Heuristic only.
 */
export function checkRegexSafety(pattern: string): { safe: boolean; reason?: string } {
  if (pattern.length > 500) return { safe: false, reason: 'Pola regex sangat panjang (>500 karakter).' };
  if (/\([^)]*[+*][^)]*\)\s*[+*]/.test(pattern)) {
    return { safe: false, reason: 'Kuantifier bersarang seperti (a+)+ berisiko catastrophic backtracking.' };
  }
  if (/(\.\*){2,}/.test(pattern) || /(\.\+){2,}/.test(pattern)) {
    return { safe: false, reason: 'Pola .* / .+ berulang berisiko backtracking lambat.' };
  }
  return { safe: true };
}

export interface FileProfile {
  path: string;
  bytes: number;
  lines: number;
  longestLine: number;
}

export interface ProjectProfile {
  fileCount: number;
  totalBytes: number;
  totalLines: number;
  largestFiles: FileProfile[];
  byExtension: Array<{ extension: string; files: number; bytes: number }>;
  /** Rough web bundle estimate: html+css+js bytes and a gzip-ish guess. */
  bundleBytes: number;
  bundleGzipEstimate: number;
  warnings: string[];
}

function byteLength(text: string): number {
  // UTF-8 byte count without TextEncoder dependency issues in tests.
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1; // surrogate pair
    } else bytes += 3;
  }
  return bytes;
}

/** Static profile of the project. Does not execute any code. */
export function profileProject(files: Record<string, string>): ProjectProfile {
  const profiles: FileProfile[] = Object.keys(files).sort().map((path) => {
    const content = files[path] ?? '';
    const lines = content.length === 0 ? 0 : content.split('\n').length;
    const longestLine = content.split('\n').reduce((max, line) => Math.max(max, line.length), 0);
    return { path, bytes: byteLength(content), lines, longestLine };
  });
  const totalBytes = profiles.reduce((sum, file) => sum + file.bytes, 0);
  const totalLines = profiles.reduce((sum, file) => sum + file.lines, 0);
  const byExtensionMap = new Map<string, { files: number; bytes: number }>();
  for (const file of profiles) {
    const dot = file.path.lastIndexOf('.');
    const extension = dot >= 0 ? file.path.slice(dot).toLowerCase() : '(tanpa ekstensi)';
    const entry = byExtensionMap.get(extension) ?? { files: 0, bytes: 0 };
    entry.files += 1;
    entry.bytes += file.bytes;
    byExtensionMap.set(extension, entry);
  }
  const bundleBytes = profiles
    .filter((file) => /\.(html|css|mjs|cjs|js|jsx|ts|tsx)$/i.test(file.path))
    .reduce((sum, file) => sum + file.bytes, 0);
  const warnings: string[] = [];
  for (const file of profiles) {
    if (file.bytes > 200_000) warnings.push(`File besar: ${file.path} (${file.bytes} byte) — pertimbangkan memecahnya.`);
    if (file.longestLine > 1000) warnings.push(`Baris sangat panjang di ${file.path} (${file.longestLine} karakter) — mungkin hasil minify/data tertanam.`);
  }
  if (bundleBytes > 500_000) warnings.push(`Estimasi bundle web ${bundleBytes} byte (>500 KB) — pertimbangkan code-splitting.`);
  // Slow-regex guard over regex literals in JS/TS files (heuristic scan).
  for (const path of Object.keys(files).sort()) {
    if (!/\.(mjs|cjs|js|jsx|ts|tsx)$/i.test(path)) continue;
    const content = files[path] ?? '';
    const literalPattern = /(?:^|[=(,:!&|?]\s*)\/((?:\\.|[^/\\\n])+)\/[gimsuy]*/g;
    let match: RegExpExecArray | null;
    while ((match = literalPattern.exec(content)) !== null) {
      const check = checkRegexSafety(match[1] ?? '');
      if (!check.safe) {
        const pos = lineColumn(content, match.index);
        warnings.push(`Regex berisiko lambat di ${path}:${pos.line} — ${check.reason}`);
      }
    }
  }
  return {
    fileCount: profiles.length,
    totalBytes,
    totalLines,
    largestFiles: [...profiles].sort((a, b) => b.bytes - a.bytes).slice(0, 10),
    byExtension: [...byExtensionMap.entries()]
      .map(([extension, entry]) => ({ extension, ...entry }))
      .sort((a, b) => b.bytes - a.bytes),
    bundleBytes,
    bundleGzipEstimate: Math.round(bundleBytes * 0.35),
    warnings,
  };
}
