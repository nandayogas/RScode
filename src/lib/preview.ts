import type { ProjectState } from './fs';

function escapeClosingTag(source: string, tag: string): string {
  return source.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`);
}

/** Assemble a self-contained preview document. The caller must sandbox the iframe without allow-same-origin. */
export function buildPreviewDocument(project: ProjectState): string {
  const htmlPath = project.files['index.html'] !== undefined
    ? 'index.html'
    : Object.keys(project.files).find((path) => path.toLowerCase().endsWith('.html'));
  const css = Object.entries(project.files)
    .filter(([path]) => path.toLowerCase().endsWith('.css'))
    .map(([, content]) => content)
    .join('\n');
  const js = Object.entries(project.files)
    .filter(([path]) => /\.(m?js)$/i.test(path))
    .map(([, content]) => content)
    .join('\n');
  const styleTag = css ? `<style>\n${escapeClosingTag(css, 'style')}\n</style>` : '';
  const scriptTag = js ? `<script>\n${escapeClosingTag(js, 'script')}\n</script>` : '';

  if (!htmlPath) {
    return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styleTag}</head><body><p>Belum ada file HTML di proyek ini.</p>${scriptTag}</body></html>`;
  }

  let html = project.files[htmlPath] ?? '';
  // Local asset tags are replaced by inlined project CSS/JS below.
  html = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*>/gi, '');
  html = html.replace(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>\s*<\/script>/gi, '');
  if (styleTag) {
    html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, `${styleTag}</head>`) : `${styleTag}${html}`;
  }
  if (scriptTag) {
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${scriptTag}</body>`) : `${html}${scriptTag}`;
  }
  return html;
}
