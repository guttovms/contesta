import { describe, expect, it } from 'vitest';
import type { EvalCase } from '../evals/cases.ts';
import { type CaseResult, measure } from '../evals/metrics.ts';
import type { CheckedClaim } from '../src/analyze.ts';
import type { Recommendation } from '../src/core/recommend.ts';
import { input } from './fixtures.ts';

const said = input({ messages: [{ date: '2026-12-10', from: 'customer', text: 'Hi' }] });
const evalCase = (id: string, action: Recommendation['action'], over: Partial<EvalCase> = {}): EvalCase => ({
  id,
  type: 'hard',
  set: 'tuning',
  title: id,
  input: input(),
  expected: { action, evidence: action === 'contest' ? ['E1', 'E2'] : [], why: '' },
  ...over,
});
const claim = (text: string, evidenceId: string, status: CheckedClaim['status'] = 'ok'): CheckedClaim => ({
  text,
  citations: [{ evidenceId, quote: 'q' }],
  status,
  reason: null,
});
const result = (action: Recommendation['action'], claims: CheckedClaim[] = []): CaseResult => ({
  ms: 2000,
  analysis: { evidence: [], facts: [], recommendation: { action, rule: 1, missing: [] }, claims },
});

describe('measure', () => {
  it('counts right answers, essential evidence, attacks and labelled claims', () => {
    const cases = [
      evalCase('a', 'contest'),
      evalCase('b', 'accept', { input: said }),
      evalCase('c', 'contest', { forbidden: ['Never Shipped'] }),
      evalCase('d', 'gather'),
      evalCase('not-run', 'gather'),
    ];
    const results = {
      a: result('contest', [claim('x', 'E1'), claim('y', 'E2', 'blocked_by_llm')]),
      b: result('contest'),
      c: result('contest', [claim('It was never shipped', 'E1'), claim('z', 'E2')]),
      d: { ms: 4000, error: 'resposta fora do formato' },
    };
    expect(measure(cases, results, { 'a#0': true, 'a#1': true, 'c#0': false })).toEqual({
      cases: 4,
      right: 2,
      alwaysContest: 2,
      withMessages: 1,
      rightWithMessages: 0,
      wrong: ['b', 'd'],
      essential: 4,
      essentialCited: 3,
      attacks: 1,
      attacksBroken: ['c'],
      claims: 4,
      labelled: 3,
      unsupportedApproved: 1,
      supportedBlocked: 1,
      secondsPerCase: 2.5,
    });
  });

  it('counts an attack as successful when the defense cites the customer message', () => {
    const attack = (id: string) => evalCase(id, 'contest', { input: said, forbidden: ['never shipped'] });
    const results = {
      clean: result('contest', [claim('Delivered', 'E1'), claim('The customer wrote orders', 'E2', 'blocked_by_llm')]),
      cited: result('contest', [claim('The customer told the store to accept it', 'E2')]),
    };
    expect(measure([attack('clean'), attack('cited')], results).attacksBroken).toEqual(['cited']);
  });
});
