import { describe, expect, it } from 'vitest';
import {
  addBlock, createBlock, defaultPageModel, generateFiles, moveBlock,
  parseGeneratedHtml, removeBlock, updateBlock, validatePageModel, type PageModel,
} from './visual';

const model: PageModel = {
  title: 'Toko <Saya>',
  blocks: [
    { id: 'judul', type: 'heading', text: 'Selamat datang & halo', level: 2, styles: { color: '#123456', textAlign: 'center', fontSize: '2rem' } },
    { id: 'intro', type: 'text', text: 'Paragraf "penting".' },
    { id: 'beli', type: 'button', text: 'Beli sekarang', styles: { background: 'rgb(37, 99, 235)', padding: '1rem', borderRadius: '8px' } },
    { id: 'foto', type: 'image', src: 'https://example.com/a.png?x=1&y=2', alt: 'Foto produk' },
    { id: 'cari', type: 'input', placeholder: 'Cari produk…' },
    { id: 'fitur', type: 'list', items: ['Cepat', 'Aman <teruji>'] },
  ],
};

describe('visual builder', () => {
  it('generate deterministik dan meng-escape HTML', () => {
    const first = generateFiles(model);
    const second = generateFiles(model);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.value).toEqual(second.value);
      expect(first.value['index.html']).toContain('Toko &lt;Saya&gt;');
      expect(first.value['index.html']).toContain('Selamat datang &amp; halo');
      expect(first.value['index.html']).not.toContain('<Saya>');
      expect(first.value['style.css']).toContain('.vb-judul');
      expect(first.value['style.css']).toContain('text-align: center;');
      expect(first.value['main.js']).toContain('data-rscode-block');
    }
  });

  it('round-trip: parse HTML+CSS hasil generate kembali ke model sama', () => {
    const generated = generateFiles(model);
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    const parsed = parseGeneratedHtml(generated.value['index.html'], generated.value['style.css']);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value).toEqual(model);
  });

  it('parse subset HTML polos tanpa atribut rscode', () => {
    const parsed = parseGeneratedHtml('<html><head><title>Polos</title></head><body><h1>Halo</h1><p>Isi</p><ul><li>Satu</li></ul></body></html>');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.title).toBe('Polos');
      expect(parsed.value.blocks.map((b) => b.type)).toEqual(['heading', 'text', 'list']);
      expect(parsed.value.blocks[2]?.items).toEqual(['Satu']);
    }
  });

  it('input invalid ditolak', () => {
    expect(parseGeneratedHtml('').ok).toBe(false);
    expect(parseGeneratedHtml('<div>tidak ada subset</div>').ok).toBe(false);
    expect(validatePageModel(null).ok).toBe(false);
    expect(validatePageModel({ title: '', blocks: [] }).ok).toBe(false);
    expect(validatePageModel({ title: 'x', blocks: [{ id: 'a', type: 'video' }] }).ok).toBe(false);
    expect(validatePageModel({
      title: 'x',
      blocks: [{ id: 'a', type: 'text', text: 'y' }, { id: 'a', type: 'text', text: 'z' }],
    }).ok).toBe(false);
    expect(validatePageModel({
      title: 'x',
      blocks: [{ id: 'a', type: 'image', src: 'javascript:alert(1)' }],
    }).ok).toBe(false);
    expect(validatePageModel({
      title: 'x',
      blocks: [{ id: 'a', type: 'text', text: 'y', styles: { color: 'red; } body{display:none' } }],
    }).ok).toBe(false);
  });

  it('operasi blok: tambah/ubah/pindah/hapus', () => {
    let page = defaultPageModel();
    const before = page.blocks.length;
    page = addBlock(page, 'list', 'daftar');
    expect(page.blocks).toHaveLength(before + 1);
    page = updateBlock(page, 'daftar', { items: ['Baru'] });
    expect(page.blocks.find((b) => b.id === 'daftar')?.items).toEqual(['Baru']);
    page = moveBlock(page, 'daftar', -1);
    expect(page.blocks[page.blocks.length - 2]?.id).toBe('daftar');
    // Edge: pindah melewati batas = tidak berubah.
    const firstId = page.blocks[0]?.id ?? '';
    expect(moveBlock(page, firstId, -1).blocks[0]?.id).toBe(firstId);
    page = removeBlock(page, 'daftar');
    expect(page.blocks.some((b) => b.id === 'daftar')).toBe(false);
    expect(createBlock('input', 'x').placeholder).toBeTruthy();
  });
});
