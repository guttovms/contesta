import type { Evidence } from './evidence.ts';
import type { Fact } from './recommend.ts';

export type Claim = { text: string; citations: { evidenceId: string; quote: string }[] };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH_DAY = new RegExp(`\\b(${MONTHS.join('|')})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, 'gi');
const two = (n: string | number) => String(n).padStart(2, '0');

const normalize = (text: string) => text.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

export const contains = (evidence: Evidence, quote: string) => normalize(quote) !== '' && normalize(evidence.text).includes(normalize(quote));

function dates(text: string) {
  return [
    ...[...text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)].map((m) => m[0]),
    ...[...text.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)].map((m) => `${m[3]}-${two(m[1])}-${two(m[2])}`),
    ...[...text.matchAll(MONTH_DAY)].map((m) => `${m[3] ? `${m[3]}-` : ''}${two(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${two(m[2])}`),
  ];
}

const amounts = (text: string) =>
  [...text.matchAll(/(?:\$|\busd)\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:usd|dollars)\b/gi)].map((m) => Number((m[1] ?? m[2]).replace(/,/g, '')));

const codes = (text: string) => (text.match(/\b[A-Z0-9]{8,}\b/gi) ?? []).filter((c) => (c.match(/\d/g) ?? []).length >= 6).map((c) => c.toUpperCase());

export function checkClaim(claim: Claim, evidence: Evidence[], today: string): string | null {
  if (!claim.citations.length) return 'não cita nenhuma prova';
  const cited: Evidence[] = [];
  for (const { evidenceId, quote } of claim.citations) {
    const found = evidence.find((e) => e.id === evidenceId);
    if (!found) return `a prova ${evidenceId} não existe`;
    if (!contains(found, quote)) return `o trecho "${quote}" não está na prova ${evidenceId}`;
    cited.push(found);
  }
  const source = cited.map((e) => `${e.date}\n${e.text}`).join('\n');
  const known = dates(source);
  const text = claim.text.replace(new RegExp(`\\bas of (?:today,? )?${today}\\b`, 'gi'), '');
  const date = dates(text).find((d) => !known.some((k) => k === d || k.endsWith(`-${d}`)));
  if (date) return `a data ${date} não está nas provas citadas`;
  const amount = amounts(claim.text).find((a) => !amounts(source).includes(a));
  if (amount !== undefined) return `o valor ${amount} não está nas provas citadas`;
  const code = codes(claim.text).find((c) => !codes(source).includes(c));
  if (code) return `o código ${code} não está nas provas citadas`;
  return null;
}

export const keepRealFacts = (facts: Fact[], evidence: Evidence[]) =>
  facts.filter((f) => evidence.some((e) => e.id === f.evidenceId && e.from === 'customer' && contains(e, f.quote)));
