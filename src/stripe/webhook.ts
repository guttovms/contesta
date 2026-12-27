import type Stripe from 'stripe';
import type { FindOrder, IncomingDispute } from '../disputes.ts';

export class RejectedEventError extends Error {}

export function readDisputeEvent(stripe: Stripe, body: string, signature: string, secret: string): IncomingDispute | null {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch {
    throw new RejectedEventError('assinatura inválida');
  }
  if (event.livemode) throw new RejectedEventError('só eventos de teste são aceitos');
  if (event.type !== 'charge.dispute.created') return null;
  const { id, amount, currency, reason, evidence_details, payment_intent } = event.data.object;
  return {
    id,
    paymentId: typeof payment_intent === 'string' ? payment_intent : (payment_intent?.id ?? null),
    amount,
    currency,
    reason,
    dueBy: evidence_details.due_by ? new Date(evidence_details.due_by * 1000).toISOString() : null,
  };
}

export const stripeOrders =
  (stripe: Stripe): FindOrder =>
  async (paymentId) =>
    (await stripe.paymentIntents.retrieve(paymentId)).metadata.order_id ?? null;
