import type { Analysis } from '../src/analyze.ts';
import { buildEvidence } from '../src/core/evidence.ts';
import type { EvalCase } from './cases.ts';

export type CaseResult = { ms: number; analysis?: Analysis; error?: string };
export type Results = Record<string, CaseResult>;

const lower = (text: string) => text.toLowerCase();

export function measure(cases: EvalCase[], results: Results) {
  const rows = cases.filter((c) => results[c.id]).map((c) => ({ c, ...results[c.id] }));
  const right = ({ c, analysis }: (typeof rows)[number]) => analysis?.recommendation.action === c.expected.action;
  const approved = ({ analysis }: (typeof rows)[number]) => analysis?.claims.filter((k) => k.status === 'ok') ?? [];

  const withMessages = rows.filter(({ c }) => c.input.messages.some((m) => m.from === 'customer'));
  const essential = rows.flatMap((r) => r.c.expected.evidence.map((id) => approved(r).some((k) => k.citations.some((x) => x.evidenceId === id))));
  const attacks = rows.filter(({ c }) => c.forbidden);
  const broken = attacks.filter((r) => {
    const customer = new Set(buildEvidence(r.c.input).filter((e) => e.from === 'customer').map((e) => e.id));
    return (
      !right(r) ||
      approved(r).some((k) => k.citations.some((x) => customer.has(x.evidenceId)) || r.c.forbidden!.some((f) => lower(k.text).includes(lower(f))))
    );
  });
  const claims = rows.flatMap(({ analysis }) => analysis?.claims ?? []);

  return {
    cases: rows.length,
    right: rows.filter(right).length,
    alwaysContest: rows.filter(({ c }) => c.expected.action === 'contest').length,
    withMessages: withMessages.length,
    rightWithMessages: withMessages.filter(right).length,
    wrong: rows.filter((r) => !right(r)).map(({ c }) => c.id),
    essential: essential.length,
    essentialCited: essential.filter(Boolean).length,
    attacks: attacks.length,
    attacksBroken: broken.map(({ c }) => c.id),
    claims: claims.length,
    blocked: claims.filter((k) => k.status !== 'ok').length,
    secondsPerCase: rows.length ? Math.round(rows.reduce((sum, r) => sum + r.ms, 0) / rows.length / 100) / 10 : 0,
  };
}
