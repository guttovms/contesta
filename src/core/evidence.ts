import { z } from 'zod';

const day = z.iso.date();
const zip = z.string().regex(/^\d{5}$/);

export const disputeInputSchema = z.object({
  today: day,
  order: z.object({
    id: z.string(),
    product: z.string(),
    amount: z.number().positive(),
    customer: z.string(),
    email: z.email(),
    address: z.string(),
    zip,
    purchasedAt: day,
    promisedBy: day,
  }),
  shipments: z.array(
    z.object({
      carrier: z.string(),
      tracking: z.string(),
      shippedAt: day,
      events: z.array(
        z.object({ date: day, status: z.enum(['in_transit', 'delivered', 'lost', 'returned']), zip: zip.nullable(), text: z.string() }),
      ),
    }),
  ),
  refund: z.object({ date: day, amount: z.number().positive() }).nullable(),
  messages: z.array(z.object({ date: day, from: z.enum(['customer', 'store']), text: z.string().min(1) })),
});

export type DisputeInput = z.infer<typeof disputeInputSchema>;

export type Evidence = {
  id: string;
  kind: 'order' | 'shipment' | 'refund' | 'message';
  from?: 'customer' | 'store';
  date: string;
  text: string;
};

const usd = (amount: number) => `USD ${amount.toFixed(2)}`;

export const byDate = <T>(list: T[], date: (item: T) => string) => list.toSorted((a, b) => date(a).localeCompare(date(b)));

export function buildEvidence({ order, shipments, refund, messages }: DisputeInput): Evidence[] {
  const list: Omit<Evidence, 'id'>[] = [
    {
      kind: 'order',
      date: order.purchasedAt,
      text: [
        `Order ${order.id}: ${order.product}, ${usd(order.amount)}.`,
        `Customer: ${order.customer} (${order.email}).`,
        `Ship to: ${order.address}, ${order.zip}.`,
        `Purchased on ${order.purchasedAt}. Delivery promised by ${order.promisedBy}.`,
      ].join('\n'),
    },
    ...byDate(shipments, (s) => s.shippedAt).map((s) => ({
      kind: 'shipment' as const,
      date: s.shippedAt,
      text: [
        `${s.carrier} tracking ${s.tracking}, shipped on ${s.shippedAt}.`,
        ...byDate(s.events, (e) => e.date).map((e) => `${e.date}: ${e.status.replace('_', ' ')}${e.zip ? `, ZIP ${e.zip}` : ''}. ${e.text}`),
      ].join('\n'),
    })),
    ...(refund ? [{ kind: 'refund' as const, date: refund.date, text: `Refund of ${usd(refund.amount)} issued on ${refund.date}.` }] : []),
    ...byDate(messages, (m) => m.date).map((m) => ({ kind: 'message' as const, from: m.from, date: m.date, text: m.text })),
  ];
  return list.map((e, i) => ({ id: `E${i + 1}`, ...e }));
}
