import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { readDisputeEvent } from '../src/stripe/webhook.ts';

const SECRET = 'whsec_test';

function signed(over: object = {}) {
  const stripe = new Stripe('sk_test_1');
  const retrieve = vi.spyOn(stripe.paymentIntents, 'retrieve').mockResolvedValue({ metadata: { order_id: '1042' } } as never);
  const object = { id: 'du_1', amount: 8900, currency: 'usd', reason: 'product_not_received', payment_intent: 'pi_1', evidence_details: { due_by: 1798761600 } };
  const body = JSON.stringify({ id: 'evt_1', object: 'event', livemode: false, type: 'charge.dispute.created', data: { object }, ...over });
  return { stripe, retrieve, body, signature: stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

describe('readDisputeEvent', () => {
  it('reads the dispute and finds the order in the payment', async () => {
    const { stripe, retrieve, body, signature } = signed();
    expect(await readDisputeEvent(stripe, body, signature, SECRET)).toEqual({
      id: 'du_1', orderId: '1042', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: '2027-01-01T00:00:00.000Z',
    });
    expect(retrieve).toHaveBeenCalledWith('pi_1');
  });

  it('refuses a changed body and a live event, and ignores other events', async () => {
    const { stripe, body, signature } = signed();
    await expect(readDisputeEvent(stripe, body.replace('8900', '1'), signature, SECRET)).rejects.toThrow('assinatura inválida');
    const live = signed({ livemode: true });
    await expect(readDisputeEvent(live.stripe, live.body, live.signature, SECRET)).rejects.toThrow('só eventos de teste');
    const other = signed({ type: 'charge.succeeded' });
    expect(await readDisputeEvent(other.stripe, other.body, other.signature, SECRET)).toBeNull();
  });
});
