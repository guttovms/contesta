import type Stripe from 'stripe';
import type { OrderFile } from '../db/schema.ts';
import type { Bank } from '../disputes.ts';
import { conversationPdf } from './conversation.ts';

export function evidenceFields({ order, shipments }: OrderFile, defense: string): Stripe.DisputeUpdateParams.Evidence {
  const list = (values: string[]) => [...new Set(values)].join(', ') || undefined;
  return {
    product_description: order.product,
    customer_name: order.customer,
    customer_email_address: order.email,
    shipping_address: `${order.address}, ${order.zip}`,
    shipping_carrier: list(shipments.map((s) => s.carrier)),
    shipping_tracking_number: list(shipments.map((s) => s.tracking)),
    shipping_date: list(shipments.map((s) => s.shippedAt)),
    uncategorized_text: defense,
  };
}

export const stripeBank = (stripe: Stripe, toPdf = conversationPdf): Bank => ({
  alreadySent: async (id, defense) => {
    const { evidence, evidence_details } = await stripe.disputes.retrieve(id);
    if (!evidence_details.submission_count) return false;
    if (evidence.uncategorized_text !== defense) throw new Error('o Stripe já tem uma resposta enviada fora do Contesta');
    return true;
  },
  send: async (id, file, defense) => {
    const evidence = evidenceFields(file, defense);
    if (file.messages.length) {
      const data = await toPdf(file);
      const upload = await stripe.files.create({ purpose: 'dispute_evidence', file: { data, name: 'messages.pdf', type: 'application/pdf' } });
      evidence.customer_communication = upload.id;
    }
    await stripe.disputes.update(id, { evidence, submit: false });
    await stripe.disputes.update(id, { submit: true });
  },
});
