import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { check } from './analyze.ts';
import { disputeInputSchema, type Evidence } from './core/evidence.ts';
import { type Claim, contains } from './core/verify.ts';
import type { Db } from './db/index.ts';
import { claims, type OrderFile } from './db/schema.ts';
import { exclusive, readDispute, readOrder, record, saveOrder, today, type Tx } from './disputes.ts';
import type { Llm } from './llm/index.ts';
import { canAnalyze } from './status.ts';

const { shipments, messages, refund } = disputeInputSchema.shape;
const filled = z.string().trim().min(1);

export const additionSchema = z.discriminatedUnion('type', [
  shipments.element.pick({ shippedAt: true }).extend({ type: z.literal('shipment'), carrier: filled, tracking: filled }),
  shipments.element.shape.events.element.extend({ type: z.literal('event'), tracking: filled, text: filled }),
  messages.element.extend({ type: z.literal('message'), text: filled }),
  refund.unwrap().extend({ type: z.literal('refund') }),
]);
export type Addition = z.infer<typeof additionSchema>;

function add(file: OrderFile, addition: Addition): OrderFile {
  switch (addition.type) {
    case 'shipment': {
      const { type: _, ...shipment } = addition;
      if (file.shipments.some((s) => s.tracking === shipment.tracking)) throw new Error(`o rastreio ${shipment.tracking} já está neste pedido`);
      return { ...file, shipments: [...file.shipments, { ...shipment, events: [] }] };
    }
    case 'event': {
      const { type: _, tracking, ...event } = addition;
      if (!file.shipments.some((s) => s.tracking === tracking)) throw new Error(`o rastreio ${tracking} não é deste pedido`);
      return { ...file, shipments: file.shipments.map((s) => (s.tracking === tracking ? { ...s, events: [...s.events, event] } : s)) };
    }
    case 'message': {
      const { type: _, ...message } = addition;
      return { ...file, messages: [...file.messages, message] };
    }
    case 'refund':
      return { ...file, refund: { date: addition.date, amount: addition.amount } };
  }
}

export function addEvidence(db: Db, id: string, addition: Addition) {
  const date = addition.type === 'shipment' ? addition.shippedAt : addition.date;
  if (date > today()) throw new Error(`o dia ${date} ainda não chegou: confira a data`);
  db.transaction((tx) => {
    const { status, orderId } = readDispute(tx, id);
    if (!canAnalyze(status) || status === 'analyzing') throw new Error(`disputa ${id} está em "${status}" e não aceita provas agora`);
    const order = readOrder(tx, orderId);
    if (!order) throw new Error('a disputa ainda não tem um pedido ligado a ela');
    saveOrder(tx, add(order.file, addition));
    record(tx, id, 'evidence_added', {}, Object.values(addition).join(', '));
  }, exclusive);
}

export type Shown = { analysisId: string | null; position: number };

function shownClaim(db: Tx, id: string, { analysisId, position }: Shown) {
  const dispute = readDispute(db, id);
  if (dispute.status !== 'ready') throw new Error(`disputa ${id} está em "${dispute.status}" e não pode ser mudada`);
  const claim = dispute.claims.find((c) => c.position === position);
  if (dispute.analysisId !== analysisId || !claim) throw new Error('a análise mudou desde que foi mostrada: revise de novo');
  return { claim, evidence: dispute.evidence };
}

function changeClaim(db: Tx, id: string, position: number, change: Partial<typeof claims.$inferInsert>, event: string, detail: string) {
  db.update(claims).set(change).where(and(eq(claims.disputeId, id), eq(claims.position, position))).run();
  record(db, id, event, { analysisId: randomUUID() }, detail);
}

function cite(ids: string[], { citations }: Claim, evidence: Evidence[]): Claim['citations'] {
  return evidence
    .filter((e) => ids.includes(e.id))
    .flatMap((e) => {
      const kept = citations.filter((c) => c.evidenceId === e.id && contains(e, c.quote));
      return kept.length ? kept : [{ evidenceId: e.id, quote: e.text }];
    });
}

export async function editClaim(db: Db, id: string, shown: Shown, edit: { text: string; evidenceIds: string[] }, llm: Llm) {
  const { claim, evidence } = shownClaim(db, id, shown);
  const known = evidence.map(({ disputeId: _, from, ...e }) => ({ ...e, ...(from && { from }) }));
  const edited = await check(today(), { text: edit.text, citations: cite(edit.evidenceIds, claim, known) }, known, llm);
  db.transaction((tx) => {
    shownClaim(tx, id, shown);
    changeClaim(tx, id, shown.position, edited, 'claim_edited', `antes: ${claim.text}`);
  }, exclusive);
}

export function releaseClaim(db: Db, id: string, shown: Shown) {
  db.transaction((tx) => {
    const { claim } = shownClaim(tx, id, shown);
    if (claim.status !== 'blocked_by_llm') throw new Error('só frases bloqueadas pelo modelo podem ser liberadas');
    changeClaim(tx, id, shown.position, { status: 'released' }, 'claim_released', claim.text);
  }, exclusive);
}

export function acceptLoss(db: Db, id: string) {
  db.transaction((tx) => {
    const { status } = readDispute(tx, id);
    if (!['received', 'ready', 'error'].includes(status)) throw new Error(`disputa ${id} está em "${status}" e não pode ser aceita`);
    record(tx, id, 'loss_accepted', { status: 'accepted', error: null });
  }, exclusive);
}
