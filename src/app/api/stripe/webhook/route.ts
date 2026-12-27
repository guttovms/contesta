import { after } from 'next/server.js';
import { analyzeDispute, readDispute, receiveDispute } from '../../../../disputes.ts';
import { getServer } from '../../../../server.ts';
import { readDisputeEvent, RejectedEventError } from '../../../../stripe/webhook.ts';

export async function POST(request: Request) {
  const { db, stripe, llm, settings } = getServer();
  try {
    const dispute = await readDisputeEvent(stripe, await request.text(), request.headers.get('stripe-signature') ?? '', settings.STRIPE_WEBHOOK_SECRET);
    if (dispute && receiveDispute(db, dispute)) {
      const { status, file } = readDispute(db, dispute.id);
      if (status === 'received' && file) after(() => analyzeDispute(db, dispute.id, llm));
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof RejectedEventError) return new Response(error.message, { status: 400 });
    throw error;
  }
}
