'use server';

import { refresh } from 'next/cache.js';
import { after } from 'next/server.js';
import { z } from 'zod';
import { approveDispute, message, readDispute, sendDispute, startAnalysis } from '../../../disputes.ts';
import { acceptLoss, addEvidence, additionSchema, editClaim, releaseClaim, type Shown } from '../../../review.ts';
import { getServer, type Server } from '../../../server.ts';
import { stripeBank } from '../../../stripe/bank.ts';

const idSchema = z.string();
const analysisSchema = z.string().nullable();
const shownSchema = z.object({ analysisId: analysisSchema, position: z.number().int() });
const editSchema = z.object({ text: z.string().trim().min(1), evidenceIds: z.array(z.string()).min(1) });

async function attempt(work: (server: Server) => unknown): Promise<string | null> {
  try {
    await work(getServer());
    return null;
  } catch (error) {
    return error instanceof z.ZodError ? `Confira os campos: ${error.issues.map((i) => i.path.join('.')).join(', ')}` : message(error);
  } finally {
    refresh();
  }
}

const start = ({ db, llm, findOrder }: Server, id: string) => after(startAnalysis(db, id, llm, findOrder));

export const analyze = async (id: string) => attempt((server) => start(server, idSchema.parse(id)));

export const addProof = async (id: string, fields: Record<string, unknown>) =>
  attempt((server) => {
    addEvidence(server.db, idSchema.parse(id), additionSchema.parse({ ...fields, amount: Number(fields.amount), zip: fields.zip || null }));
    start(server, id);
  });

export const edit = async (id: string, shown: Shown, change: z.input<typeof editSchema>) =>
  attempt(({ db, llm }) => editClaim(db, idSchema.parse(id), shownSchema.parse(shown), editSchema.parse(change), llm));

export const release = async (id: string, shown: Shown) =>
  attempt(({ db }) => releaseClaim(db, idSchema.parse(id), shownSchema.parse(shown)));

export const accept = async (id: string) => attempt(({ db }) => acceptLoss(db, idSchema.parse(id)));

export const approveAndSend = async (id: string, analysisId: string | null) =>
  attempt(async ({ db, stripe }) => {
    if (readDispute(db, idSchema.parse(id)).status !== 'approved') approveDispute(db, id, analysisSchema.parse(analysisId));
    await sendDispute(db, id, stripeBank(stripe));
  });
