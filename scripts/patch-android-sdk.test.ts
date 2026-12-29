import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module without type declarations
import { patchGradleSdk, resolveSdk } from './patch-android-sdk.mjs';

const gradle = `android {
    compileSdk = 37
    defaultConfig {
        minSdk = 24
        targetSdk = 37
    }
}`;

describe('patchGradleSdk', () => {
  it('lowers compile/target SDK to the installed CI platform', () => {
    const patched = patchGradleSdk(gradle, 36);
    expect(patched).toContain('compileSdk = 36');
    expect(patched).toContain('targetSdk = 36');
    expect(patched).toContain('minSdk = 24');
  });

  it('is a no-op when generated SDK is already supported', () => {
    expect(patchGradleSdk(gradle, 37)).toBe(gradle);
    expect(patchGradleSdk(gradle.replaceAll('37', '35'), 36)).toContain(
      'compileSdk = 35',
    );
  });

  it('leaves unrelated content untouched (edge: no SDK keys)', () => {
    const other = 'plugins { id("com.android.application") }';
    expect(patchGradleSdk(other, 36)).toBe(other);
  });

  it('rejects invalid SDK levels (failure)', () => {
    expect(() => patchGradleSdk(gradle, 0)).toThrow();
    expect(() => patchGradleSdk(gradle, 36.5)).toThrow();
    expect(() => resolveSdk({ RSCODE_ANDROID_SDK: 'abc' })).toThrow();
  });

  it('defaults to 36 and honors explicit env', () => {
    expect(resolveSdk({})).toBe(36);
    expect(resolveSdk({ RSCODE_ANDROID_SDK: '37' })).toBe(37);
  });
});
