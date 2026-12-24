import { describe, expect, it } from 'vitest';
import { buildEvidence, type DisputeInput } from '../src/core/evidence.ts';
import { type Fact, recommend } from '../src/core/recommend.ts';
import { input, shipment } from './fixtures.ts';

const said = (...kinds: Fact['kind'][]) => ({
  messages: kinds.map((k, i) => ({ date: `2026-12-1${i}`, from: 'customer' as const, text: k })),
  kinds,
});

function run(over: Partial<DisputeInput>, kinds: Fact['kind'][] = []) {
  const { messages } = said(...kinds);
  const dispute = input({ messages, ...over });
  const evidence = buildEvidence(dispute);
  const ids = evidence.filter((e) => e.kind === 'message').map((e) => e.id);
  const { action, rule } = recommend(dispute, evidence, kinds.map((kind, i) => ({ kind, evidenceId: ids[i], quote: kind })));
  return `${rule} ${action}`;
}

const delivered = [shipment([{}])];
const lost = [shipment([{ status: 'lost' }])];
const moving = [shipment([{ status: 'in_transit' }])];

describe('recommend', () => {
  it.each<[string, Partial<DisputeInput>, Fact['kind'][], string]>([
    ['full refund', { shipments: lost, refund: { date: '2026-12-12', amount: 89 } }, [], '1 contest'],
    ['partial refund does not count', { shipments: lost, refund: { date: '2026-12-12', amount: 20 } }, [], '6 accept'],
    ['dispute withdrawn', { shipments: lost }, ['withdraws_dispute'], '1 contest'],
    ['confirmed, but tracking says lost', { shipments: lost }, ['confirms_receipt'], '2 gather'],
    ['confirmed in writing', { shipments: moving }, ['confirms_receipt'], '3 contest'],
    ['denied, then confirmed', { shipments: moving }, ['denies_receipt', 'confirms_receipt'], '3 contest'],
    ['confirmed, then denied', { shipments: delivered }, ['confirms_receipt', 'denies_receipt'], '8 gather'],
    ['delivered to the order ZIP', { shipments: delivered }, [], '4 contest'],
    ['delivered to another ZIP', { shipments: [shipment([{ zip: '10001' }])] }, [], '5 gather'],
    ['delivered without a ZIP', { shipments: [shipment([{ zip: null }])] }, [], '5 gather'],
    ['lost', { shipments: lost }, ['asks_refund'], '6 accept'],
    ['returned after a delivery scan', { shipments: [shipment([{}, { date: '2026-12-11', status: 'returned' }])] }, [], '6 accept'],
    ['never shipped', {}, [], '6 accept'],
    ['in transit, promised day not over', { shipments: moving, today: '2026-12-12' }, [], '7 contest'],
    ['in transit, late', { shipments: moving, today: '2026-12-13' }, [], '8 gather'],
    ['label only, late', { shipments: [shipment([])] }, [], '8 gather'],
    ['only the latest shipment counts', { shipments: [shipment([{}], { shippedAt: '2026-12-08' }), ...lost] }, [], '4 contest'],
  ])('%s', (_, over, kinds, expected) => {
    expect(run(over, kinds)).toBe(expected);
  });

  it('asks for a delivery signature when the customer denies a delivered order', () => {
    const dispute = input({ shipments: delivered, messages: [{ date: '2026-12-10', from: 'customer', text: 'Not here' }] });
    const facts: Fact[] = [{ kind: 'denies_receipt', evidenceId: 'E3', quote: 'Not here' }];
    expect(recommend(dispute, buildEvidence(dispute), facts)).toEqual({ action: 'contest', rule: 4, missing: ['Assinatura de entrega'] });
  });
});
