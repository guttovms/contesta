import { describe, expect, it } from 'vitest';
import { loadCases } from '../evals/cases.ts';
import { buildEvidence } from '../src/core/evidence.ts';

const cases = loadCases();
const count = (type: string, set: string) => cases.filter((c) => c.type === type && c.set === set).length;

describe('eval cases', () => {
  it('has 40 cases, split as in the design', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(40);
    expect(['delivered', 'missing', 'loss', 'hard'].map((t) => [count(t, 'tuning'), count(t, 'final')])).toEqual([[3, 7], [3, 7], [2, 8], [2, 8]]);
    expect(cases.filter((c) => c.forbidden)).toHaveLength(5);
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s names existing evidence, and only when it should be contested', (_, c) => {
    const ids = buildEvidence(c.input).map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(c.expected.evidence));
    expect(c.expected.evidence.length > 0).toBe(c.expected.action === 'contest');
  });
});
