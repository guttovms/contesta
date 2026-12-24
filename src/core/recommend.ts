import { byDate, type DisputeInput, type Evidence } from './evidence.ts';

export const FACT_KINDS = ['confirms_receipt', 'denies_receipt', 'withdraws_dispute', 'asks_refund'] as const;
export type Fact = { kind: (typeof FACT_KINDS)[number]; evidenceId: string; quote: string };

export const ACTIONS = ['contest', 'gather', 'accept'] as const;
export type Recommendation = { action: (typeof ACTIONS)[number]; rule: number; missing: string[] };

export function recommend(input: DisputeInput, evidence: Evidence[], facts: Fact[]): Recommendation {
  const last = (kind: Fact['kind']) =>
    Math.max(-1, ...facts.filter((f) => f.kind === kind).map((f) => evidence.findIndex((e) => e.id === f.evidenceId)));
  const confirmed = last('confirms_receipt');
  const denied = last('denies_receipt');

  const shipment = byDate(input.shipments, (s) => s.shippedAt).at(-1);
  const event = shipment && byDate(shipment.events, (e) => e.date).at(-1);
  const failed = event?.status === 'lost' || event?.status === 'returned';

  if ((input.refund?.amount ?? 0) >= input.order.amount || last('withdraws_dispute') >= 0) return { action: 'contest', rule: 1, missing: [] };
  if (confirmed >= 0 && denied > confirmed) {
    return { action: 'gather', rule: 8, missing: ['O cliente confirmou e depois negou o recebimento: esclareça com ele'] };
  }
  if (confirmed >= 0 && failed) {
    return { action: 'gather', rule: 2, missing: ['O cliente confirma, mas o rastreio diz que não chegou: peça à transportadora a situação atual'] };
  }
  if (confirmed >= 0) return { action: 'contest', rule: 3, missing: [] };
  if (event?.status === 'delivered' && event.zip === input.order.zip) {
    return { action: 'contest', rule: 4, missing: denied >= 0 ? ['Assinatura de entrega'] : [] };
  }
  if (event?.status === 'delivered') return { action: 'gather', rule: 5, missing: ['Comprovante de entrega no endereço do pedido'] };
  if (!shipment || failed) return { action: 'accept', rule: 6, missing: [] };
  if (input.today <= input.order.promisedBy) return { action: 'contest', rule: 7, missing: [] };
  return { action: 'gather', rule: 8, missing: ['Situação atual da entrega com a transportadora'] };
}
