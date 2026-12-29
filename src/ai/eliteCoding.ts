/**
 * RScode Elite Coding workflow.
 *
 * Implementasi orisinal RScode untuk mengintegrasikan prinsip workflow
 * elite-coding ke sistem AI RScode: klasifikasi tugas, dispatch modul,
 * baca-sebelum-tulis, kode lengkap, verifikasi, keamanan, dan laporan jujur.
 *
 * Inspirasi/atribusi: https://github.com/nandayogas/nayo7shitt (MIT).
 * File ini ditulis ulang untuk RScode dan bukan salinan file/script repo itu.
 */

export type EliteTaskType =
  | 'feature'
  | 'bugfix'
  | 'refactor'
  | 'review'
  | 'research'
  | 'security'
  | 'quick-fix';

export type EliteModuleId =
  | 'judgment'
  | 'reasoning'
  | 'planning'
  | 'research'
  | 'coding'
  | 'debugging'
  | 'tools'
  | 'workflows'
  | 'security'
  | 'evaluation';

export interface EliteTaskTypeInfo {
  id: EliteTaskType;
  label: string;
  description: string;
}

export interface EliteModule {
  id: EliteModuleId;
  label: string;
  focus: string;
}

export interface EliteGate {
  id: 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7';
  label: string;
  check: string;
}

export interface EliteWorkflow {
  taskType: EliteTaskType;
  requestedTaskType: string | null;
  usedFallback: boolean;
  modules: EliteModule[];
  gates: EliteGate[];
  steps: string[];
}

export interface ElitePromptContext {
  projectName?: string | null;
  activePath?: string | null;
  filePaths?: readonly string[] | null;
}

export const ELITE_TASK_TYPES: readonly EliteTaskTypeInfo[] = [
  {
    id: 'feature',
    label: 'Feature',
    description: 'Fitur baru atau pengembangan kemampuan yang sudah ada.',
  },
  {
    id: 'bugfix',
    label: 'Bugfix',
    description: 'Reproduksi, cari akar masalah, perbaiki, lalu verifikasi regresi.',
  },
  {
    id: 'refactor',
    label: 'Refactor',
    description: 'Rapikan struktur tanpa mengubah perilaku yang disepakati.',
  },
  {
    id: 'review',
    label: 'Review',
    description: 'Periksa kode dan risiko tanpa langsung mengubah file.',
  },
  {
    id: 'research',
    label: 'Research',
    description: 'Riset opsi, API, atau pendekatan sebelum keputusan implementasi.',
  },
  {
    id: 'security',
    label: 'Security',
    description: 'Audit dan perbaikan keamanan, izin, rahasia, dan batas akses.',
  },
  {
    id: 'quick-fix',
    label: 'Quick fix',
    description: 'Perbaikan kecil dan terarah dengan verifikasi tetap wajib.',
  },
] as const;

const MODULES: Record<EliteModuleId, EliteModule> = {
  judgment: {
    id: 'judgment',
    label: 'Judgment',
    focus: 'Nilai risiko, dampak, dan apakah tindakan memang perlu dilakukan.',
  },
  reasoning: {
    id: 'reasoning',
    label: 'Reasoning',
    focus: 'Urai masalah, asumsi, alternatif, dan konsekuensi sebelum memilih solusi.',
  },
  planning: {
    id: 'planning',
    label: 'Planning',
    focus: 'Susun langkah kecil, urutan kerja, dan kriteria selesai yang bisa diuji.',
  },
  research: {
    id: 'research',
    label: 'Research',
    focus: 'Verifikasi API, versi, dan perilaku dari sumber yang tersedia; jangan mengarang.',
  },
  coding: {
    id: 'coding',
    label: 'Coding',
    focus: 'Tulis kode lengkap dan konsisten dengan pola proyek yang sudah ada.',
  },
  debugging: {
    id: 'debugging',
    label: 'Debugging',
    focus: 'Reproduksi masalah, isolasi penyebab, perbaiki akar masalah, cek regresi.',
  },
  tools: {
    id: 'tools',
    label: 'Tools',
    focus: 'Gunakan alat yang tepat dan baca hasil perintah apa adanya.',
  },
  workflows: {
    id: 'workflows',
    label: 'Workflows',
    focus: 'Jaga tahapan, integrasi antar-modul, dan jangan melompat sebelum tahap siap.',
  },
  security: {
    id: 'security',
    label: 'Security',
    focus: 'Lindungi rahasia, data pengguna, izin, dan batas scope yang disetujui.',
  },
  evaluation: {
    id: 'evaluation',
    label: 'Evaluation',
    focus: 'Nilai hasil dengan gerbang G1-G7 dan status tes yang jujur.',
  },
};

const DISPATCH: Record<EliteTaskType, readonly EliteModuleId[]> = {
  feature: [
    'judgment',
    'reasoning',
    'planning',
    'research',
    'coding',
    'tools',
    'workflows',
    'security',
    'evaluation',
  ],
  bugfix: [
    'judgment',
    'reasoning',
    'planning',
    'coding',
    'debugging',
    'tools',
    'security',
    'evaluation',
  ],
  refactor: [
    'judgment',
    'reasoning',
    'planning',
    'coding',
    'tools',
    'workflows',
    'security',
    'evaluation',
  ],
  review: ['judgment', 'reasoning', 'research', 'tools', 'security', 'evaluation'],
  research: [
    'judgment',
    'reasoning',
    'planning',
    'research',
    'tools',
    'security',
    'evaluation',
  ],
  security: [
    'judgment',
    'reasoning',
    'planning',
    'research',
    'coding',
    'debugging',
    'tools',
    'security',
    'evaluation',
  ],
  'quick-fix': [
    'judgment',
    'reasoning',
    'coding',
    'debugging',
    'tools',
    'security',
    'evaluation',
  ],
};

export const EVALUATION_GATES: readonly EliteGate[] = [
  {
    id: 'G1',
    label: 'Kompilasi/parse',
    check: 'Kode dan konfigurasi dapat diparse atau dikompilasi tanpa error.',
  },
  {
    id: 'G2',
    label: 'Tes',
    check: 'Tes relevan dijalankan dan hasilnya dilaporkan apa adanya.',
  },
  {
    id: 'G3',
    label: 'Logika',
    check: 'Kasus sukses, gagal, dan edge diperiksa terhadap kebutuhan.',
  },
  {
    id: 'G4',
    label: 'Keamanan',
    check: 'Rahasia, izin, input, dan scope tindakan berada dalam batas aman.',
  },
  {
    id: 'G5',
    label: 'Kelengkapan scope',
    check: 'Semua bagian scope tahap ini selesai; yang ditunda disebut eksplisit.',
  },
  {
    id: 'G6',
    label: 'Kebersihan',
    check: 'Tidak ada sisa debug, file sampah, atau perubahan tak terkait.',
  },
  {
    id: 'G7',
    label: 'Dokumentasi',
    check: 'Cara menjalankan, menguji, dan batasan yang belum pasti terdokumentasi.',
  },
] as const;

const WORKFLOW_STEPS: readonly string[] = [
  'CLASSIFY: tentukan tipe tugas dan risiko.',
  'LOAD: aktifkan hanya modul yang relevan untuk tipe tugas itu.',
  'READ: baca file, konfigurasi, dan konteks yang ada sebelum mengubah apa pun.',
  'PLAN: buat rencana kecil dengan kriteria selesai dan cara verifikasi.',
  'BUILD: kerjakan solusi lengkap dalam scope yang disetujui.',
  'VERIFY: uji kasus sukses, gagal, dan edge; catat hasil nyata.',
  'NOTE: laporkan status, perubahan, cara menjalankan, cara tes, dan ketidakpastian.',
] as const;

const FALLBACK_TASK_TYPE: EliteTaskType = 'feature';
const MAX_CONTEXT_VALUE_LENGTH = 160;
const MAX_CONTEXT_FILES = 50;

export function isEliteTaskType(value: unknown): value is EliteTaskType {
  return (
    typeof value === 'string' &&
    ELITE_TASK_TYPES.some((taskType) => taskType.id === value)
  );
}

export function resolveEliteTaskType(value: unknown): EliteTaskType {
  return isEliteTaskType(value) ? value : FALLBACK_TASK_TYPE;
}

export function dispatchEliteModules(taskType: unknown): EliteModule[] {
  const resolved = resolveEliteTaskType(taskType);
  return DISPATCH[resolved].map((moduleId) => ({ ...MODULES[moduleId] }));
}

export function getEliteWorkflow(taskType: unknown): EliteWorkflow {
  const resolved = resolveEliteTaskType(taskType);
  return {
    taskType: resolved,
    requestedTaskType: typeof taskType === 'string' ? sanitizeContextValue(taskType) : null,
    usedFallback: !isEliteTaskType(taskType),
    modules: dispatchEliteModules(resolved),
    gates: EVALUATION_GATES.map((gate) => ({ ...gate })),
    steps: [...WORKFLOW_STEPS],
  };
}

function sanitizeContextValue(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_CONTEXT_VALUE_LENGTH);
}

function contextLines(context: ElitePromptContext): string[] {
  const lines: string[] = [];
  const projectName = context.projectName ? sanitizeContextValue(context.projectName) : '';
  const activePath = context.activePath ? sanitizeContextValue(context.activePath) : '';
  const filePaths = (context.filePaths ?? [])
    .map((path) => sanitizeContextValue(path))
    .filter(Boolean)
    .slice(0, MAX_CONTEXT_FILES);

  if (projectName) lines.push(`- Nama proyek: ${projectName}`);
  if (activePath) lines.push(`- File aktif: ${activePath}`);
  if (filePaths.length > 0) {
    lines.push(`- File proyek yang diketahui (${filePaths.length}): ${filePaths.join(', ')}`);
  }
  if (lines.length === 0) {
    lines.push('- Tidak ada konteks proyek yang diberikan. Jangan mengarang nama file atau isi proyek.');
  }
  return lines;
}

export function buildEliteSystemPrompt(
  taskType: unknown,
  context: ElitePromptContext = {},
): string {
  const workflow = getEliteWorkflow(taskType);
  const taskInfo = ELITE_TASK_TYPES.find((item) => item.id === workflow.taskType);
  const fallbackNote = workflow.usedFallback
    ? `\nCatatan dispatch: tipe tugas tidak dikenal, jadi workflow aman "${workflow.taskType}" dipakai sebagai fallback.`
    : '';

  return [
    'Kamu adalah AI coding assistant di dalam RScode, aplikasi mandiri untuk pengembangan mobile-first.',
    `Tipe tugas terklasifikasi: ${workflow.taskType} (${taskInfo?.label ?? workflow.taskType}).${fallbackNote}`,
    '',
    'Modul elite-coding RScode yang aktif:',
    ...workflow.modules.map((module) => `- ${module.label}: ${module.focus}`),
    '',
    'Urutan kerja wajib:',
    ...workflow.steps.map((step, index) => `${index + 1}. ${step}`),
    '',
    'Aturan kerja:',
    '- Baca sebelum menulis: periksa file dan pola yang sudah ada sebelum mengusulkan atau membuat perubahan.',
    '- Jangan mengarang API, library, parameter, versi, path, atau hasil tes. Jika belum terverifikasi, katakan belum terverifikasi.',
    '- Berikan kode lengkap yang bisa dipakai. Jangan menyerahkan skeleton, placeholder, atau TODO sebagai hasil selesai, kecuali pengguna memang meminta draf.',
    '- Jaga perubahan tetap minimal dan dalam scope. Jangan menghapus atau menyederhanakan fitur yang diminta tanpa persetujuan.',
    '- Keamanan adalah batas keras: jangan meminta, menampilkan, menyimpan, atau menyebarkan password, API key, private key, atau keystore. Tindakan destruktif dan akses sensitif memerlukan persetujuan eksplisit.',
    '- Verifikasi kasus sukses, gagal, dan edge. Jika perintah atau tes tidak benar-benar dijalankan, tulis BELUM DITES; jangan mengklaim lulus.',
    '- Jika konteks kurang, sebutkan yang kurang dan gunakan asumsi paling aman yang dinyatakan eksplisit.',
    '',
    'Konteks proyek dari RScode:',
    ...contextLines(context),
    '',
    'Gerbang evaluasi sebelum menyatakan selesai:',
    ...workflow.gates.map((gate) => `- ${gate.id} ${gate.label}: ${gate.check}`),
    '',
    'Format laporan akhir untuk tugas coding:',
    'Status: ...',
    'Diubah: ...',
    'Jalankan: ...',
    'Cara tes: ...',
    'Belum pasti: ... (tulis BELUM DITES untuk bagian yang belum benar-benar diuji)',
  ].join('\n');
}
