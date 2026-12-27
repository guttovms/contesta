import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { evidenceFields, stripeBank } from '../src/stripe/bank.ts';
import { conversationHtml } from '../src/stripe/conversation.ts';
import { readDisputeEvent, stripeOrders } from '../src/stripe/webhook.ts';
import { input, shipment } from './fixtures.ts';

const SECRET = 'whsec_test';

function signed(over: object = {}) {
  const stripe = new Stripe('sk_test_1');
  const object = { id: 'du_1', amount: 8900, currency: 'usd', reason: 'product_not_received', payment_intent: 'pi_1', evidence_details: { due_by: 1798761600 } };
  const body = JSON.stringify({ id: 'evt_1', object: 'event', livemode: false, type: 'charge.dispute.created', data: { object }, ...over });
  return { stripe, body, signature: stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

describe('readDisputeEvent', () => {
  it('reads the dispute without asking Stripe anything else', () => {
    const { stripe, body, signature } = signed();
    expect(readDisputeEvent(stripe, body, signature, SECRET)).toEqual({
      id: 'du_1', paymentId: 'pi_1', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: '2027-01-01T00:00:00.000Z',
    });
  });

  it('refuses a changed body and a live event, and ignores other events', () => {
    const { stripe, body, signature } = signed();
    expect(() => readDisputeEvent(stripe, body.replace('8900', '1'), signature, SECRET)).toThrow('assinatura inválida');
    const live = signed({ livemode: true });
    expect(() => readDisputeEvent(live.stripe, live.body, live.signature, SECRET)).toThrow('só eventos de teste');
    const other = signed({ type: 'charge.succeeded' });
    expect(readDisputeEvent(other.stripe, other.body, other.signature, SECRET)).toBeNull();
  });
});

describe('stripeOrders', () => {
  it('finds the order in the payment', async () => {
    const stripe = new Stripe('sk_test_1');
    const retrieve = vi.spyOn(stripe.paymentIntents, 'retrieve').mockResolvedValueOnce({ metadata: { order_id: '1042' } } as never).mockResolvedValueOnce({ metadata: {} } as never);
    expect([await stripeOrders(stripe)('pi_1'), await stripeOrders(stripe)('pi_2')]).toEqual(['1042', null]);
    expect(retrieve.mock.calls).toEqual([['pi_1'], ['pi_2']]);
  });
});

const messages = [{ date: '2026-12-10', from: 'customer' as const, text: '<img src="https://example.com/x"> & it’s "late"' }];
const { today: _, ...file } = input({ shipments: [shipment([{}]), shipment([], { carrier: 'FedEx', tracking: '770123450011' })], messages });

describe('stripeBank', () => {
  it('fills the fields of the bank form', () => {
    expect(evidenceFields(file, 'Delivered.')).toEqual({
      product_description: 'Ceramic mug set',
      customer_name: 'Jane Doe',
      customer_email_address: 'jane@example.com',
      shipping_address: '12 Oak St, Austin, TX, 78701',
      shipping_carrier: 'USPS, FedEx',
      shipping_tracking_number: '9400111899223100001, 770123450011',
      shipping_date: '2026-12-03',
      uncategorized_text: 'Delivered.',
    });
  });

  it('saves a draft with the conversation before the final submission', async () => {
    const stripe = new Stripe('sk_test_1');
    vi.spyOn(stripe.files, 'create').mockResolvedValue({ id: 'file_1' } as never);
    const update = vi.spyOn(stripe.disputes, 'update').mockResolvedValue({} as never);
    await stripeBank(stripe, async () => Buffer.from('pdf')).send('du_1', file, 'Delivered.');
    expect(update.mock.calls).toEqual([
      ['du_1', { evidence: expect.objectContaining({ customer_communication: 'file_1', uncategorized_text: 'Delivered.' }), submit: false }],
      ['du_1', { submit: true }],
    ]);
  });

  it('recognizes its own defense and refuses an answer sent from somewhere else', async () => {
    const stripe = new Stripe('sk_test_1');
    const has = (submission_count: number, uncategorized_text: string | null) =>
      vi.spyOn(stripe.disputes, 'retrieve').mockResolvedValue({ evidence: { uncategorized_text }, evidence_details: { submission_count } } as never);
    has(0, 'Delivered.');
    expect(await stripeBank(stripe).alreadySent('du_1', 'Delivered.')).toBe(false);
    has(1, 'Delivered.');
    expect(await stripeBank(stripe).alreadySent('du_1', 'Delivered.')).toBe(true);
    has(1, 'Other text');
    await expect(stripeBank(stripe).alreadySent('du_1', 'Delivered.')).rejects.toThrow('fora do Contesta');
  });

  it('tells the conversation in order, even when a message was added later', () => {
    const at = (date: string) => ({ date, from: 'customer' as const, text: `Written on ${date}` });
    const html = conversationHtml({ ...file, messages: [at('2026-12-10'), at('2026-12-12'), at('2026-12-05')] });
    expect(html.match(/Written on [\d-]+/g)).toEqual(['Written on 2026-12-05', 'Written on 2026-12-10', 'Written on 2026-12-12']);
  });

  it('shows customer text as text, never as HTML', () => {
    const html = conversationHtml(file);
    expect(html).toContain('overflow-wrap: anywhere');
    expect(html).not.toContain('<img');
    expect(html).toContain('&#60;img src=&#34;https://example.com/x&#34;&#62; &#38; it’s &#34;late&#34;');
  });
});
