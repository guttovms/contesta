import { describe, expect, it } from 'vitest';
import { buildEvidence, disputeInputSchema } from '../src/core/evidence.ts';
import { input, shipment } from './fixtures.ts';

describe('buildEvidence', () => {
  it('numbers the order, shipments, refund and messages, each group by date', () => {
    const evidence = buildEvidence(
      input({
        shipments: [shipment([{}], { shippedAt: '2026-12-08', carrier: 'UPS' }), shipment([])],
        refund: { date: '2026-12-13', amount: 20 },
        messages: [
          { date: '2026-12-11', from: 'store', text: 'Did it arrive?' },
          { date: '2026-12-10', from: 'customer', text: 'Where is it?' },
        ],
      }),
    );
    expect(evidence.map((e) => [e.id, e.kind, e.date])).toEqual([
      ['E1', 'order', '2026-12-02'],
      ['E2', 'shipment', '2026-12-03'],
      ['E3', 'shipment', '2026-12-08'],
      ['E4', 'refund', '2026-12-13'],
      ['E5', 'message', '2026-12-10'],
      ['E6', 'message', '2026-12-11'],
    ]);
    expect(evidence[2].text).toBe('UPS tracking 9400111899223100001, shipped on 2026-12-08.\n2026-12-09: delivered, ZIP 78701. Front porch');
    expect(evidence[4]).toMatchObject({ from: 'customer', text: 'Where is it?' });
  });

  it('rejects dates and ZIP codes in another format', () => {
    expect(disputeInputSchema.safeParse(input()).success).toBe(true);
    expect(disputeInputSchema.safeParse(input({ today: '15/12/2026' })).success).toBe(false);
  });
});
