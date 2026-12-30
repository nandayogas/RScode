import { describe, expect, it } from 'vitest';
import {
  artifactDownloadGuidance, buildGitHubUrls, createWorkspaceSnapshot, estimateCosts,
  generateDeploymentConfigs, githubHeaders, listRunArtifacts, listWorkflowRuns,
  parseGitHubRepo, parseWorkspaceSnapshot, pickLatestAndroidRun, previewSnapshotRestore,
  summarizeRuns, validateBranchName, type FetchLike, type WorkflowRun,
} from './cloud';
import { defaultProject } from './fs';
import { initGit } from './git';
import { DEFAULT_SETTINGS } from './settings';

const REF = { owner: 'nandayogas', repo: 'RScode', branch: 'main' };

function run(partial: Partial<WorkflowRun>): WorkflowRun {
  return {
    id: 1, name: 'Android debug APK', runNumber: 1, status: 'completed', conclusion: 'success',
    branch: 'main', event: 'push', createdAt: '2026-12-30T00:00:00Z', updatedAt: '2026-12-30T00:10:00Z',
    htmlUrl: 'https://github.com/nandayogas/RScode/actions/runs/1', ...partial,
  };
}

describe('cloud: parse repo GitHub', () => {
  it('sukses: owner/repo, URL https, URL ssh, branch kustom', () => {
    expect(parseGitHubRepo('nandayogas/RScode')).toEqual({ ok: true, value: REF });
    expect(parseGitHubRepo('https://github.com/nandayogas/RScode.git')).toEqual({ ok: true, value: REF });
    expect(parseGitHubRepo('git@github.com:nandayogas/RScode.git', 'fitur/x')).toEqual({
      ok: true, value: { ...REF, branch: 'fitur/x' },
    });
  });
  it('gagal: kosong, format salah, host lain, owner/repo invalid, branch invalid', () => {
    expect(parseGitHubRepo('').ok).toBe(false);
    expect(parseGitHubRepo('hanya-satu').ok).toBe(false);
    expect(parseGitHubRepo('https://gitlab.com/a/b').ok).toBe(false);
    expect(parseGitHubRepo('-jahat/repo').ok).toBe(false);
    expect(parseGitHubRepo('owner/repo spasi').ok).toBe(false);
    expect(parseGitHubRepo('owner/repo', 'branch..jahat').ok).toBe(false);
    expect(validateBranchName('main')).toBeNull();
    expect(validateBranchName('a b')).not.toBeNull();
    expect(validateBranchName('/main')).not.toBeNull();
    expect(validateBranchName('main.lock')).not.toBeNull();
  });
  it('URL API terbangun + path contents ter-encode; traversal ditolak', () => {
    const urls = buildGitHubUrls(REF, 'src/file saya.ts');
    expect(urls.ok).toBe(true);
    if (urls.ok) {
      expect(urls.value.apiWorkflowRuns).toContain('/repos/nandayogas/RScode/actions/runs?branch=main');
      expect(urls.value.apiContents).toContain('/contents/src/file%20saya.ts?ref=main');
      expect(urls.value.actionsPage).toBe('https://github.com/nandayogas/RScode/actions');
    }
    expect(buildGitHubUrls(REF, '../rahasia').ok).toBe(false);
  });
});

describe('cloud: GitHub Actions dengan fetch injeksi', () => {
  const okFetch = (payload: unknown): FetchLike => async () => ({ ok: true, status: 200, json: async () => payload });

  it('sukses: runs + artifacts terparse; token hanya di header', async () => {
    let seenHeaders: Record<string, string> | undefined;
    const fetchFn: FetchLike = async (url, init) => {
      seenHeaders = init?.headers;
      expect(url).not.toContain('token-rahasia');
      return {
        ok: true, status: 200,
        json: async () => ({
          workflow_runs: [{
            id: 7, name: 'Android debug APK', run_number: 3, status: 'completed', conclusion: 'failure',
            head_branch: 'main', event: 'push', created_at: '2026-12-30T00:00:00Z',
            updated_at: '2026-12-30T00:05:00Z', html_url: 'https://github.com/x/y/actions/runs/7',
          }, { bukan: 'run' }],
        }),
      };
    };
    const runs = await listWorkflowRuns(fetchFn, REF, 'token-rahasia');
    expect(runs.ok).toBe(true);
    if (runs.ok) {
      expect(runs.value).toHaveLength(1);
      expect(runs.value[0]?.conclusion).toBe('failure');
    }
    expect(seenHeaders?.Authorization).toBe('Bearer token-rahasia');

    const artifacts = await listRunArtifacts(okFetch({
      artifacts: [{ id: 9, name: 'rscode-debug-apk', size_in_bytes: 1234, expired: false, created_at: 'a', expires_at: 'b', archive_download_url: 'https://api.github.com/x' }],
    }), REF, 7);
    expect(artifacts.ok && artifacts.value[0]?.name).toBe('rscode-debug-apk');
  });

  it('gagal: HTTP error, jaringan error (token teredaksi), JSON rusak, format asing', async () => {
    const notFound: FetchLike = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const missing = await listWorkflowRuns(notFound, REF);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toContain('404');

    const boom: FetchLike = async () => { throw new Error('koneksi putus token-rahasia'); };
    const failed = await listWorkflowRuns(boom, REF, 'token-rahasia');
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.error).not.toContain('token-rahasia');
      expect(failed.error).toContain('[token disembunyikan]');
    }

    const badJson: FetchLike = async () => ({ ok: true, status: 200, json: async () => { throw new Error('no'); } });
    expect((await listWorkflowRuns(badJson, REF)).ok).toBe(false);
    expect((await listWorkflowRuns(okFetch({ asing: true }), REF)).ok).toBe(false);
    expect((await listRunArtifacts(okFetch({ artifacts: [] }), REF, -1)).ok).toBe(false);
    expect(githubHeaders('ada spasi').ok).toBe(false);
    expect(githubHeaders()).toEqual({
      ok: true,
      value: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    });
  });

  it('ringkasan run + panduan artifact (sukses/gagal/berjalan/kosong)', () => {
    const runs = [run({ id: 3, runNumber: 3 }), run({ id: 2, conclusion: 'failure' }), run({ id: 1, status: 'in_progress', conclusion: null, name: 'CI lain' })];
    const summary = summarizeRuns(runs);
    expect(summary).toMatchObject({ total: 3, running: 1, succeeded: 1, failed: 1, successRate: 0.5 });
    expect(pickLatestAndroidRun(runs)?.id).toBe(3);
    expect(summarizeRuns([]).label).toContain('Belum ada');
    expect(pickLatestAndroidRun([])).toBeNull();

    const guidance = artifactDownloadGuidance(REF, run({}), [{
      id: 1, name: 'rscode-debug-apk', sizeBytes: 10, expired: false, createdAt: '', expiresAt: '2027-01-01', archiveDownloadUrl: '',
    }]);
    expect(guidance.steps.join(' ')).toContain('Artifacts');
    expect(artifactDownloadGuidance(REF, run({ conclusion: 'failure' }), []).steps[0]).toContain('log error');
    expect(artifactDownloadGuidance(REF, null, []).steps[0]).toContain('Belum ada run');
  });
});

describe('cloud: snapshot workspace', () => {
  it('sukses: round-trip export/import + preview konflik restore', () => {
    const project = defaultProject();
    const snapshot = createWorkspaceSnapshot({ project, settings: DEFAULT_SETTINGS, git: initGit() });
    const parsed = parseWorkspaceSnapshot(JSON.stringify(snapshot));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.project.name).toBe(project.name);
    expect(parsed.value.templates.length).toBeGreaterThan(0);

    const current = {
      project: { ...project, files: { ...project.files, 'index.html': 'diubah', 'baru.txt': 'x' } },
      settings: { ...DEFAULT_SETTINGS, theme: 'light' as const },
      git: null,
    };
    delete (current.project.files as Record<string, string>)['README.md'];
    const preview = previewSnapshotRestore(current, parsed.value);
    expect(preview.filesChanged).toContain('index.html');
    expect(preview.filesAdded).toContain('README.md');
    expect(preview.filesRemoved).toContain('baru.txt');
    expect(preview.settingsChanged).toBe(true);
    expect(preview.gitChanged).toBe(true);
    expect(preview.summary).toContain('ditimp');
  });

  it('gagal: checksum diubah, kind/skema salah, proyek invalid, JSON rusak', () => {
    const snapshot = createWorkspaceSnapshot({ project: defaultProject(), settings: DEFAULT_SETTINGS, git: null });
    const tampered = { ...snapshot, project: { ...snapshot.project, name: 'diubah-diam-diam' } };
    const rejected = parseWorkspaceSnapshot(JSON.stringify(tampered));
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error).toContain('Checksum');
    expect(parseWorkspaceSnapshot('{"kind":"lain"}').ok).toBe(false);
    expect(parseWorkspaceSnapshot(JSON.stringify({ ...snapshot, schemaVersion: 99 })).ok).toBe(false);
    expect(parseWorkspaceSnapshot('{rusak').ok).toBe(false);
    expect(parseWorkspaceSnapshot(null).ok).toBe(false);
  });

  it('edge: proyek kosong tanpa git tetap valid', () => {
    const snapshot = createWorkspaceSnapshot({
      project: { name: 'kosong', files: {}, folders: [] }, settings: DEFAULT_SETTINGS, git: null, templates: [],
    });
    expect(parseWorkspaceSnapshot(snapshot).ok).toBe(true);
  });
});

describe('cloud: deployment + biaya', () => {
  it('sukses: config Pages/static/checklist ter-generate', () => {
    const configs = generateDeploymentConfigs({ projectName: 'Proyek Saya', owner: 'nandayogas', repo: 'RScode' });
    expect(configs.ok).toBe(true);
    if (!configs.ok) return;
    expect(Object.keys(configs.value).sort()).toEqual([
      'deploy/ANDROID-RELEASE-CHECKLIST.md', 'deploy/README.md', 'deploy/github-pages.workflow.yml',
      'deploy/netlify.toml', 'deploy/vercel.json',
    ]);
    expect(configs.value['deploy/github-pages.workflow.yml']).toContain('actions/deploy-pages');
    expect(configs.value['deploy/github-pages.workflow.yml']).toContain('.github/workflows/deploy-pages.yml');
    expect(configs.value['deploy/ANDROID-RELEASE-CHECKLIST.md']).toContain('PLAYSTORE-RELEASE.md');
    expect(JSON.parse(configs.value['deploy/vercel.json'] ?? '{}')).toBeTruthy();
  });
  it('gagal: owner/repo/publishDir invalid; nama proyek ber-newline dibersihkan', () => {
    expect(generateDeploymentConfigs({ projectName: 'x', owner: '-jahat', repo: 'y' }).ok).toBe(false);
    expect(generateDeploymentConfigs({ projectName: 'x', owner: 'a', repo: 'b', publishDir: '../keluar' }).ok).toBe(false);
    const cleaned = generateDeploymentConfigs({ projectName: 'jahat\nname: disisipkan', owner: 'a', repo: 'b' });
    expect(cleaned.ok).toBe(true);
    if (cleaned.ok) expect(cleaned.value['deploy/github-pages.workflow.yml']).not.toContain('\nname: disisipkan');
  });
  it('estimasi biaya: hitungan, kuota termasuk, peringatan, disclaimer', () => {
    const estimate = estimateCosts({
      actionsRunsPerMonth: 30, minutesPerRun: 10, actionsIncludedMinutes: 200,
      actionsPricePerMinuteUsd: 0.01, storageGb: 2, storagePricePerGbMonthUsd: 0.5,
      aiRequestsPerMonth: 100, aiCostPerRequestUsd: 0.002,
    });
    expect(estimate.ok).toBe(true);
    if (!estimate.ok) return;
    expect(estimate.value.actionsMinutesPerMonth).toBe(300);
    expect(estimate.value.actionsBillableMinutes).toBe(100);
    expect(estimate.value.totalUsdPerMonth).toBeCloseTo(1 + 1 + 0.2);
    expect(estimate.value.disclaimer).toContain('bukan tagihan');
  });
  it('estimasi biaya gagal/edge: negatif, NaN, semua nol', () => {
    const base = {
      actionsRunsPerMonth: 0, minutesPerRun: 0, actionsIncludedMinutes: 0, actionsPricePerMinuteUsd: 0,
      storageGb: 0, storagePricePerGbMonthUsd: 0, aiRequestsPerMonth: 0, aiCostPerRequestUsd: 0,
    };
    expect(estimateCosts({ ...base, storageGb: -1 }).ok).toBe(false);
    expect(estimateCosts({ ...base, aiRequestsPerMonth: Number.NaN }).ok).toBe(false);
    const zero = estimateCosts(base);
    expect(zero.ok && zero.value.totalUsdPerMonth).toBe(0);
  });
});
