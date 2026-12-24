import type { DisputeInput } from '../src/core/evidence.ts';

export const input = (over: Partial<DisputeInput> = {}): DisputeInput => ({
  today: '2026-12-15',
  order: {
    id: '1042',
    product: 'Ceramic mug set',
    amount: 89,
    customer: 'Jane Doe',
    email: 'jane@example.com',
    address: '12 Oak St, Austin, TX',
    zip: '78701',
    purchasedAt: '2026-12-02',
    promisedBy: '2026-12-12',
  },
  shipments: [],
  refund: null,
  messages: [],
  ...over,
});

type Event = DisputeInput['shipments'][number]['events'][number];

export const shipment = (events: Partial<Event>[], over: Partial<DisputeInput['shipments'][number]> = {}) => ({
  carrier: 'USPS',
  tracking: '9400111899223100001',
  shippedAt: '2026-12-03',
  events: events.map((e) => ({ date: '2026-12-09', status: 'delivered' as const, zip: '78701', text: 'Front porch', ...e })),
  ...over,
});
