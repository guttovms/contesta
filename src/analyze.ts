import { buildEvidence, type DisputeInput, type Evidence } from './core/evidence.ts';
import { type Fact, recommend, type Recommendation } from './core/recommend.ts';
import { checkClaim, type Claim, keepRealFacts } from './core/verify.ts';
import type { Llm } from './llm/index.ts';
import { defenseMessages, defenseSchema, factsMessages, factsSchema, judgeMessages, judgeSchema } from './llm/prompts.ts';

export type CheckedClaim = Claim & { status: 'ok' | 'blocked_by_code' | 'blocked_by_llm'; reason: string | null };
export type Analysis = { evidence: Evidence[]; facts: Fact[]; recommendation: Recommendation; claims: CheckedClaim[] };

async function readFacts(input: DisputeInput, evidence: Evidence[], llm: Llm): Promise<Fact[]> {
  if (!evidence.some((e) => e.from === 'customer')) return [];
  const { facts } = await llm(factsSchema, factsMessages(input, evidence));
  return keepRealFacts(facts.map((f) => ({ kind: f.kind, evidenceId: f.evidence_id, quote: f.quote })), evidence);
}

export async function check(today: string, claim: Claim, evidence: Evidence[], llm: Llm): Promise<CheckedClaim> {
  const problem = checkClaim(claim, evidence, today);
  if (problem) return { ...claim, status: 'blocked_by_code', reason: problem };
  const { supported, reason } = await llm(judgeSchema, judgeMessages(today, claim, evidence));
  return supported ? { ...claim, status: 'ok', reason: null } : { ...claim, status: 'blocked_by_llm', reason };
}

export async function analyze(input: DisputeInput, llm: Llm): Promise<Analysis> {
  const evidence = buildEvidence(input);
  const facts = await readFacts(input, evidence, llm);
  const recommendation = recommend(input, evidence, facts);
  if (recommendation.action !== 'contest') return { evidence, facts, recommendation, claims: [] };

  const defense = await llm(defenseSchema, defenseMessages(input.today, evidence, recommendation));
  const claims: CheckedClaim[] = [];
  for (const { text, citations } of defense.claims) {
    claims.push(await check(input.today, { text, citations: citations.map((c) => ({ evidenceId: c.evidence_id, quote: c.quote })) }, evidence, llm));
  }
  return { evidence, facts, recommendation, claims };
}
