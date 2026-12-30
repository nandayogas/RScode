/**
 * Visual builder page model + deterministic code generation (Phase 4).
 *
 * Honest scope: a block model (heading/text/button/image/input/list) that
 * generates plain HTML/CSS/JS files, and can parse back the supported
 * subset of that generated HTML (plus simple hand-written equivalents).
 * It is not a full WYSIWYG designer and arbitrary HTML will not round-trip.
 */

export type BlockType = 'heading' | 'text' | 'button' | 'image' | 'input' | 'list';

export interface BlockStyles {
  color?: string;
  background?: string;
  fontSize?: string;
  textAlign?: 'left' | 'center' | 'right';
  padding?: string;
  borderRadius?: string;
}

export interface VisualBlock {
  id: string;
  type: BlockType;
  /** heading/text/button label. */
  text?: string;
  /** heading level 1-3. */
  level?: 1 | 2 | 3;
  /** image source / button link target. */
  src?: string;
  alt?: string;
  placeholder?: string;
  items?: string[];
  styles?: BlockStyles;
}

export interface PageModel {
  title: string;
  blocks: VisualBlock[];
}

export type VisualResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const BLOCK_TYPES: BlockType[] = ['heading', 'text', 'button', 'image', 'input', 'list'];

let blockCounter = 0;
export function newBlockId(): string {
  blockCounter += 1;
  return `b${Date.now().toString(36)}${blockCounter}`;
}

export function createBlock(type: BlockType, id: string = newBlockId()): VisualBlock {
  switch (type) {
    case 'heading': return { id, type, text: 'Judul baru', level: 1 };
    case 'text': return { id, type, text: 'Teks baru' };
    case 'button': return { id, type, text: 'Klik saya' };
    case 'image': return { id, type, src: 'https://example.com/gambar.png', alt: 'Gambar' };
    case 'input': return { id, type, placeholder: 'Ketik di sini…' };
    case 'list': return { id, type, items: ['Item pertama', 'Item kedua'] };
  }
}

export function defaultPageModel(): PageModel {
  return {
    title: 'Halaman Visual',
    blocks: [
      { id: 'judul', type: 'heading', text: 'Halo dari Visual Builder', level: 1, styles: { textAlign: 'center' } },
      { id: 'intro', type: 'text', text: 'Edit blok di panel Visual, lalu terapkan ke proyek.' },
      { id: 'aksi', type: 'button', text: 'Klik saya' },
    ],
  };
}

const SAFE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
/** CSS values we are willing to emit: colors, sizes, keywords. No url()/expression/;{} */
const SAFE_CSS_VALUE = /^[#a-zA-Z0-9(),.%\s-]+$/;

export function validatePageModel(value: unknown): VisualResult<PageModel> {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Model halaman harus berupa objek.' };
  const candidate = value as Partial<PageModel>;
  if (typeof candidate.title !== 'string' || !candidate.title.trim()) {
    return { ok: false, error: 'Judul halaman tidak boleh kosong.' };
  }
  if (!Array.isArray(candidate.blocks)) return { ok: false, error: 'blocks harus berupa array.' };
  if (candidate.blocks.length > 200) return { ok: false, error: 'Maksimal 200 blok per halaman.' };
  const ids = new Set<string>();
  const blocks: VisualBlock[] = [];
  for (const raw of candidate.blocks) {
    if (!raw || typeof raw !== 'object') return { ok: false, error: 'Setiap blok harus berupa objek.' };
    const block = raw as Partial<VisualBlock>;
    if (typeof block.id !== 'string' || !SAFE_ID.test(block.id)) {
      return { ok: false, error: `ID blok tidak valid: ${String(block.id)}` };
    }
    if (ids.has(block.id)) return { ok: false, error: `ID blok duplikat: ${block.id}` };
    ids.add(block.id);
    if (!block.type || !BLOCK_TYPES.includes(block.type)) {
      return { ok: false, error: `Tipe blok tidak dikenal: ${String(block.type)}` };
    }
    const clean: VisualBlock = { id: block.id, type: block.type };
    if (block.text !== undefined) {
      if (typeof block.text !== 'string' || block.text.length > 2000) return { ok: false, error: `Teks blok ${block.id} tidak valid.` };
      clean.text = block.text;
    }
    if (block.level !== undefined) {
      if (block.level !== 1 && block.level !== 2 && block.level !== 3) return { ok: false, error: `Level heading blok ${block.id} harus 1-3.` };
      clean.level = block.level;
    }
    for (const key of ['src', 'alt', 'placeholder'] as const) {
      const field = block[key];
      if (field !== undefined) {
        if (typeof field !== 'string' || field.length > 2000) return { ok: false, error: `Field ${key} blok ${block.id} tidak valid.` };
        clean[key] = field;
      }
    }
    if (clean.src !== undefined && /^\s*javascript:/i.test(clean.src)) {
      return { ok: false, error: `src blok ${block.id} tidak boleh memakai skema javascript:.` };
    }
    if (block.items !== undefined) {
      if (!Array.isArray(block.items) || block.items.some((item) => typeof item !== 'string' || item.length > 500)) {
        return { ok: false, error: `Items blok ${block.id} harus array teks.` };
      }
      clean.items = [...block.items];
    }
    if (block.styles !== undefined) {
      if (!block.styles || typeof block.styles !== 'object') return { ok: false, error: `Styles blok ${block.id} tidak valid.` };
      const styles: BlockStyles = {};
      for (const key of ['color', 'background', 'fontSize', 'padding', 'borderRadius'] as const) {
        const field = block.styles[key];
        if (field !== undefined) {
          if (typeof field !== 'string' || !SAFE_CSS_VALUE.test(field) || /url|expression/i.test(field)) {
            return { ok: false, error: `Nilai CSS ${key} blok ${block.id} tidak aman/valid: ${String(field)}` };
          }
          styles[key] = field.trim();
        }
      }
      if (block.styles.textAlign !== undefined) {
        if (!['left', 'center', 'right'].includes(block.styles.textAlign)) {
          return { ok: false, error: `textAlign blok ${block.id} harus left/center/right.` };
        }
        styles.textAlign = block.styles.textAlign;
      }
      clean.styles = styles;
    }
    blocks.push(clean);
  }
  return { ok: true, value: { title: candidate.title.trim().slice(0, 200), blocks } };
}

export function addBlock(model: PageModel, type: BlockType, id?: string): PageModel {
  return { ...model, blocks: [...model.blocks, createBlock(type, id)] };
}

export function removeBlock(model: PageModel, id: string): PageModel {
  return { ...model, blocks: model.blocks.filter((block) => block.id !== id) };
}

export function moveBlock(model: PageModel, id: string, direction: -1 | 1): PageModel {
  const index = model.blocks.findIndex((block) => block.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= model.blocks.length) return model;
  const blocks = [...model.blocks];
  const [moved] = blocks.splice(index, 1);
  if (moved) blocks.splice(target, 0, moved);
  return { ...model, blocks };
}

export function updateBlock(model: PageModel, id: string, patch: Partial<VisualBlock>): PageModel {
  return { ...model, blocks: model.blocks.map((block) => (block.id === id ? { ...block, ...patch, id: block.id } : block)) };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function unescapeHtml(value: string): string {
  return value
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function blockClass(id: string): string {
  return `vb-${id}`;
}

function blockHtml(block: VisualBlock): string {
  const attrs = `class="${blockClass(block.id)}" data-rscode-block="${block.type}" data-rscode-id="${escapeHtml(block.id)}"`;
  switch (block.type) {
    case 'heading': {
      const level = block.level ?? 1;
      return `    <h${level} ${attrs}>${escapeHtml(block.text ?? '')}</h${level}>`;
    }
    case 'text':
      return `    <p ${attrs}>${escapeHtml(block.text ?? '')}</p>`;
    case 'button':
      return `    <button type="button" ${attrs}>${escapeHtml(block.text ?? '')}</button>`;
    case 'image':
      return `    <img ${attrs} src="${escapeHtml(block.src ?? '')}" alt="${escapeHtml(block.alt ?? '')}" />`;
    case 'input':
      return `    <input ${attrs} type="text" placeholder="${escapeHtml(block.placeholder ?? '')}" />`;
    case 'list': {
      const items = (block.items ?? []).map((item) => `      <li>${escapeHtml(item)}</li>`).join('\n');
      return `    <ul ${attrs}>\n${items}\n    </ul>`;
    }
  }
}

const STYLE_PROPS: Array<[keyof BlockStyles, string]> = [
  ['color', 'color'],
  ['background', 'background'],
  ['fontSize', 'font-size'],
  ['textAlign', 'text-align'],
  ['padding', 'padding'],
  ['borderRadius', 'border-radius'],
];

export interface GeneratedFiles {
  'index.html': string;
  'style.css': string;
  'main.js': string;
}

/** Deterministic generation: same model in, byte-identical files out. */
export function generateFiles(model: PageModel): VisualResult<GeneratedFiles> {
  const validated = validatePageModel(model);
  if (!validated.ok) return validated;
  const page = validated.value;
  const html = [
    '<!doctype html>',
    '<html lang="id">',
    '<head>',
    '  <meta charset="UTF-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `  <title>${escapeHtml(page.title)}</title>`,
    '  <link rel="stylesheet" href="style.css" />',
    '</head>',
    '<body>',
    '  <main data-rscode-page="1">',
    ...page.blocks.map(blockHtml),
    '  </main>',
    '  <script src="main.js"></script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
  const cssRules = [
    'body { font-family: system-ui, sans-serif; margin: 2rem; line-height: 1.5; }',
    'img { max-width: 100%; }',
    'input { display: block; margin: .5rem 0; padding: .6rem .8rem; }',
    'button { padding: .6rem 1rem; cursor: pointer; }',
  ];
  for (const block of page.blocks) {
    if (!block.styles) continue;
    const declarations = STYLE_PROPS
      .filter(([key]) => block.styles?.[key])
      .map(([key, cssName]) => `  ${cssName}: ${block.styles?.[key]};`);
    if (declarations.length) cssRules.push(`.${blockClass(block.id)} {\n${declarations.join('\n')}\n}`);
  }
  const js = [
    '// Dihasilkan RScode Visual Builder. Aman diedit manual;',
    '// sinkronisasi balik hanya membaca subset HTML yang didukung.',
    "document.querySelectorAll('button[data-rscode-block=\"button\"]').forEach((button) => {",
    "  button.addEventListener('click', () => {",
    "    button.dataset.clicked = String(Number(button.dataset.clicked || '0') + 1);",
    '  });',
    '});',
    '',
  ].join('\n');
  return { ok: true, value: { 'index.html': html, 'style.css': `${cssRules.join('\n')}\n`, 'main.js': js } };
}

function parseCssStyles(css: string | undefined): Map<string, BlockStyles> {
  const byClass = new Map<string, BlockStyles>();
  if (!css) return byClass;
  const rulePattern = /\.(vb-[A-Za-z0-9_-]+)\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = rulePattern.exec(css)) !== null) {
    const styles: BlockStyles = {};
    for (const declaration of (match[2] ?? '').split(';')) {
      const colon = declaration.indexOf(':');
      if (colon < 0) continue;
      const name = declaration.slice(0, colon).trim();
      const value = declaration.slice(colon + 1).trim();
      const entry = STYLE_PROPS.find(([, cssName]) => cssName === name);
      if (!entry || !value) continue;
      if (entry[0] === 'textAlign') {
        if (value === 'left' || value === 'center' || value === 'right') styles.textAlign = value;
      } else {
        styles[entry[0]] = value;
      }
    }
    if (Object.keys(styles).length) byClass.set(match[1] ?? '', styles);
  }
  return byClass;
}

function attrValue(attrs: string, name: string): string | undefined {
  const match = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, 'i').exec(attrs)
    ?? new RegExp(`${name}\\s*=\\s*'([^']*)'`, 'i').exec(attrs);
  return match ? unescapeHtml(match[1] ?? '') : undefined;
}

const TAG_TO_TYPE: Record<string, BlockType> = {
  h1: 'heading', h2: 'heading', h3: 'heading', p: 'text', button: 'button', img: 'image', input: 'input', ul: 'list', ol: 'list',
};

/**
 * Parse the supported subset of HTML back into blocks. Elements carrying
 * data-rscode-block (our generated output) round-trip fully; plain
 * h1-h3/p/button/img/input/ul elements are also recognized. Anything else
 * is ignored (reported via `ignored` count in the error-free path only
 * through model comparison by the caller).
 */
export function parseGeneratedHtml(html: string, css?: string): VisualResult<PageModel> {
  if (typeof html !== 'string' || !html.trim()) return { ok: false, error: 'HTML kosong.' };
  const titleMatch = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
  const title = titleMatch ? unescapeHtml((titleMatch[1] ?? '').trim()) : 'Halaman Visual';
  const stylesByClass = parseCssStyles(css);
  const blocks: VisualBlock[] = [];
  const usedIds = new Set<string>();
  const elementPattern = /<(h1|h2|h3|p|button|img|input|ul|ol)\b([^>]*)>(?:([\s\S]*?)<\/\1>)?/gi;
  let match: RegExpExecArray | null;
  let counter = 0;
  while ((match = elementPattern.exec(html)) !== null) {
    const tag = (match[1] ?? '').toLowerCase();
    const attrs = match[2] ?? '';
    const inner = match[3] ?? '';
    const declaredType = attrValue(attrs, 'data-rscode-block');
    const type = (declaredType && BLOCK_TYPES.includes(declaredType as BlockType)
      ? declaredType as BlockType
      : TAG_TO_TYPE[tag]) as BlockType;
    counter += 1;
    let id = attrValue(attrs, 'data-rscode-id') ?? '';
    if (!SAFE_ID.test(id) || usedIds.has(id)) id = `blok${counter}`;
    usedIds.add(id);
    const block: VisualBlock = { id, type };
    const textContent = unescapeHtml(inner.replace(/<[^>]+>/g, '')).trim();
    if (type === 'heading') {
      block.level = (tag === 'h2' ? 2 : tag === 'h3' ? 3 : 1) as 1 | 2 | 3;
      block.text = textContent;
    } else if (type === 'text' || type === 'button') {
      block.text = textContent;
    } else if (type === 'image') {
      block.src = attrValue(attrs, 'src') ?? '';
      block.alt = attrValue(attrs, 'alt') ?? '';
    } else if (type === 'input') {
      block.placeholder = attrValue(attrs, 'placeholder') ?? '';
    } else if (type === 'list') {
      block.items = [...inner.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
        .map((item) => unescapeHtml((item[1] ?? '').replace(/<[^>]+>/g, '')).trim());
    }
    const styles = stylesByClass.get(blockClass(id));
    if (styles) block.styles = styles;
    blocks.push(block);
    if (blocks.length > 200) return { ok: false, error: 'Terlalu banyak elemen (>200) untuk subset visual.' };
  }
  if (blocks.length === 0) {
    return { ok: false, error: 'Tidak ada elemen subset visual (h1-h3/p/button/img/input/ul) ditemukan di HTML.' };
  }
  return validatePageModel({ title: title || 'Halaman Visual', blocks });
}
