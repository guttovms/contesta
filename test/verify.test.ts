import { describe, expect, it } from 'vitest';
import { buildEvidence } from '../src/core/evidence.ts';
import { checkClaim, keepRealFacts } from '../src/core/verify.ts';
import { input, shipment } from './fixtures.ts';

const evidence = buildEvidence(
  input({
    shipments: [shipment([{}])],
    messages: [
      { date: '2026-12-10', from: 'customer', text: 'Got it,  thanks! It’s lovely' },
      { date: '2026-12-11', from: 'store', text: 'You confirmed receipt' },
    ],
  }),
);
const check = (text: string, ...citations: [string, string][]) =>
  checkClaim({ text, citations: citations.map(([evidenceId, quote]) => ({ evidenceId, quote })) }, evidence, '2026-12-15');

const DELIVERY: [string, string] = ['E2', 'delivered, ZIP 78701'];

describe('checkClaim', () => {
  it.each([
    ['The parcel was delivered on 2026-12-09.', DELIVERY],
    ['The parcel was delivered on December 9, 2026.', DELIVERY],
    ['The parcel was delivered on Dec 9th.', DELIVERY],
    ['The parcel was delivered on 12/09/2026.', DELIVERY],
    ['USPS tracking 9400111899223100001 shows delivery.', DELIVERY],
    ['The order cost $89.', ['E1', 'Ceramic mug set, USD 89.00']],
    ['On December 10 the customer confirmed receipt.', ['E3', "got it, thanks! it's lovely"]],
    ['The promised date has not passed as of 2026-12-15.', DELIVERY],
    ['The promised date has not passed as of TODAY, 2026-12-15.', DELIVERY],
  ] as [string, [string, string]][])('accepts %j', (text, citation) => {
    expect(check(text, citation)).toBeNull();
  });

  it.each([
    ['It arrived.', [], 'não cita nenhuma prova'],
    ['It arrived.', [['E9', 'delivered']], 'a prova E9 não existe'],
    ['It was signed for.', [['E2', 'signed by Jane']], 'o trecho "signed by Jane" não está na prova E2'],
    ['It arrived.', [['E2', ' ']], 'o trecho " " não está na prova E2'],
    ['Delivered on December 8, 2026.', [DELIVERY], 'a data 2026-12-08 não está nas provas citadas'],
    ['Delivered on Dec 8.', [DELIVERY], 'a data 12-08 não está nas provas citadas'],
    ['Delivered on 2026-12-15.', [DELIVERY], 'a data 2026-12-15 não está nas provas citadas'],
    ['Delivered on 2026-12-15, as of 2026-12-15.', [DELIVERY], 'a data 2026-12-15 não está nas provas citadas'],
    ['The promised date has not passed as of 2026-12-14.', [DELIVERY], 'a data 2026-12-14 não está nas provas citadas'],
    ['The customer paid $98.', [['E1', 'Ceramic mug set']], 'o valor 98 não está nas provas citadas'],
    ['Tracking 9400111899223100002 shows delivery.', [DELIVERY], 'o código 9400111899223100002 não está nas provas citadas'],
  ] as [string, [string, string][], string][])('blocks %j', (text, citations, reason) => {
    expect(check(text, ...citations)).toBe(reason);
  });
});

describe('keepRealFacts', () => {
  it('keeps only facts quoted from a customer message', () => {
    const fact = (evidenceId: string, quote: string) => ({ kind: 'confirms_receipt' as const, evidenceId, quote });
    const real = fact('E3', 'Got it, thanks!');
    expect(keepRealFacts([real, fact('E3', 'I received it'), fact('E4', 'You confirmed receipt'), fact('E9', 'Got it')], evidence)).toEqual([real]);
  });
});
