import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs module without type declarations
import { errorTail, escapeWorkflowCommand } from './ci-diagnose.mjs';

describe('ci-diagnose helpers', () => {
  it('escapes workflow command characters', () => {
    expect(escapeWorkflowCommand('a%b\nc\rd')).toBe('a%25b%0Ac%0Dd');
  });
  it('extracts failure section from Gradle output', () => {
    const out = 'noise\nFAILURE: Build failed\n> Could not find x\nmore';
    expect(errorTail(out)).toContain('Could not find x');
    expect(errorTail(out)).not.toContain('noise');
  });
  it('falls back to tail when no failure marker (edge)', () => {
    expect(errorTail('one\ntwo', 1)).toBe('two');
    expect(errorTail('')).toBe('');
  });
});
