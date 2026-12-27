import type Stripe from 'stripe';
import type { IncomingDispute } from '../disputes.ts';

export class RejectedEventError extends Error {}

export async function readDisputeEvent(stripe: Stripe, body: string, signature: string, secret: string): Promise<IncomingDispute | null> {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch {
    throw new RejectedEventError('assinatura inválida');
  }
  if (event.livemode) throw new RejectedEventError('só eventos de teste são aceitos');
  if (event.type !== 'charge.dispute.created') return null;
  const { id, amount, currency, reason, evidence_details, payment_intent } = event.data.object;
  const payment = typeof payment_intent === 'string' ? await stripe.paymentIntents.retrieve(payment_intent) : payment_intent;
  return {
    id,
    orderId: payment?.metadata.order_id ?? null,
    amount,
    currency,
    reason,
    dueBy: evidence_details.due_by ? new Date(evidence_details.due_by * 1000).toISOString() : null,
  };
}
