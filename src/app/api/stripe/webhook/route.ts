import { after } from 'next/server.js';
import { analyzeDispute, readDispute, receiveDispute } from '../../../../disputes.ts';
import { getServer } from '../../../../server.ts';
import { readDisputeEvent, RejectedEventError } from '../../../../stripe/webhook.ts';

export async function POST(request: Request) {
  const { db, stripe, llm, findOrder, settings } = getServer();
  try {
    const dispute = readDisputeEvent(stripe, await request.text(), request.headers.get('stripe-signature') ?? '', settings.STRIPE_WEBHOOK_SECRET);
    if (dispute && receiveDispute(db, dispute) && readDispute(db, dispute.id).status === 'received') {
      after(() => analyzeDispute(db, dispute.id, llm, findOrder));
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof RejectedEventError) return new Response(error.message, { status: 400 });
    throw error;
  }
}
