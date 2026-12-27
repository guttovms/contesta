import { randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { analyze } from './analyze.ts';
import type { Db } from './db/index.ts';
import { claims, disputes, evidence, history, type OrderFile, orders } from './db/schema.ts';
import type { Llm } from './llm/index.ts';
import { canAnalyze, isApproved, isOverdue } from './status.ts';

export type Dispute = typeof disputes.$inferSelect;
export type Tx = Pick<Db, 'select' | 'insert' | 'update' | 'delete'>;

export type IncomingDispute = Pick<Dispute, 'id' | 'paymentId' | 'amount' | 'currency' | 'reason' | 'dueBy'>;
export type FindOrder = (paymentId: string) => Promise<string | null>;

export function record(db: Tx, id: string, event: string, change: Partial<Dispute>, detail: string | null = null) {
  if (Object.keys(change).length) db.update(disputes).set(change).where(eq(disputes.id, id)).run();
  db.insert(history).values({ disputeId: id, at: new Date().toISOString(), event, detail }).run();
}

export const exclusive = { behavior: 'immediate' } as const;

export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const today = () => new Intl.DateTimeFormat('en-CA').format(new Date());

export const saveOrder = (db: Tx, file: OrderFile) =>
  db.insert(orders).values({ id: file.order.id, file }).onConflictDoUpdate({ target: orders.id, set: { file } }).run();

export function receiveDispute(db: Db, incoming: IncomingDispute): boolean {
  const status = incoming.reason === 'product_not_received' ? 'received' : 'unsupported';
  return db.transaction((tx) => {
    const { changes } = tx.insert(disputes).values({ ...incoming, status }).onConflictDoNothing().run();
    if (changes) record(tx, incoming.id, 'received', {});
    return changes > 0;
  });
}

export const listDisputes = (db: Db) =>
  db
    .select({
      id: disputes.id,
      status: disputes.status,
      amount: disputes.amount,
      currency: disputes.currency,
      dueBy: disputes.dueBy,
      recommendation: disputes.recommendation,
      order: orders.file,
    })
    .from(disputes)
    .leftJoin(orders, eq(disputes.orderId, orders.id))
    .orderBy(sql`${disputes.dueBy} is null`, asc(disputes.dueBy))
    .all();

export class UnknownDisputeError extends Error {}

export function readDispute(db: Tx, id: string) {
  const dispute = db.select().from(disputes).where(eq(disputes.id, id)).get();
  if (!dispute) throw new UnknownDisputeError(`disputa ${id} não encontrada`);
  return {
    ...dispute,
    evidence: db.select().from(evidence).where(eq(evidence.disputeId, id)).orderBy(sql`rowid`).all(),
    claims: db.select().from(claims).where(eq(claims.disputeId, id)).orderBy(asc(claims.position)).all(),
    history: db.select().from(history).where(eq(history.disputeId, id)).orderBy(asc(history.id)).all(),
  };
}

export const readOrder = (db: Tx, id: string | null) => (id ? db.select().from(orders).where(eq(orders.id, id)).get() : undefined);

export function startAnalysis(db: Db, id: string, llm: Llm, findOrder: FindOrder): () => Promise<void> {
  const analysisId = randomUUID();
  const { orderId: linked, paymentId } = db.transaction((tx) => {
    const dispute = readDispute(tx, id);
    if (!canAnalyze(dispute.status)) throw new Error(`disputa ${id} está em "${dispute.status}" e não pode ser analisada`);
    record(tx, id, 'analysis_started', { status: 'analyzing', analysisId, error: null });
    return dispute;
  }, exclusive);

  const ifCurrent = (save: (tx: Tx) => void) =>
    db.transaction((tx) => {
      if (tx.select().from(disputes).where(and(eq(disputes.id, id), eq(disputes.analysisId, analysisId))).get()) save(tx);
    }, exclusive);

  return async () => {
    try {
      const orderId = linked ?? (paymentId && (await findOrder(paymentId)));
      const order = readOrder(db, orderId);
      if (!order) throw new Error(`pedido não encontrado: ${orderId ?? 'o pagamento não tem order_id'}`);
      if (!linked) ifCurrent((tx) => record(tx, id, 'order_found', { orderId: order.id }));

      const result = await analyze({ ...order.file, today: today() }, llm);
      ifCurrent((tx) => {
        tx.delete(evidence).where(eq(evidence.disputeId, id)).run();
        tx.delete(claims).where(eq(claims.disputeId, id)).run();
        tx.insert(evidence).values(result.evidence.map((e) => ({ ...e, disputeId: id }))).run();
        if (result.claims.length) tx.insert(claims).values(result.claims.map((c, position) => ({ ...c, disputeId: id, position }))).run();
        record(tx, id, 'analyzed', { status: 'ready', file: order.file, recommendation: result.recommendation }, result.recommendation.action);
      });
    } catch (error) {
      ifCurrent((tx) => record(tx, id, 'analysis_failed', { status: 'error', error: message(error) }, message(error)));
    }
  };
}

export type Bank = {
  alreadySent: (disputeId: string, defense: string) => Promise<boolean>;
  send: (disputeId: string, file: OrderFile, defense: string) => Promise<void>;
};

class OutdatedAnalysisError extends Error {}

const PROMISE_NOT_OVER = 7;
const STRIPE_TEXT_LIMIT = 20_000;

const defenseOf = (dispute: ReturnType<typeof readDispute>) => dispute.claims.filter(isApproved).map((c) => c.text).join('\n\n');

function checkDates({ dueBy, recommendation, file }: Pick<Dispute, 'dueBy' | 'recommendation' | 'file'>) {
  if (isOverdue(dueBy)) throw new Error(`o prazo venceu em ${dueBy}`);
  if (recommendation?.rule === PROMISE_NOT_OVER && file && file.order.promisedBy < today()) {
    throw new OutdatedAnalysisError(`a data prometida, ${file.order.promisedBy}, passou desde a análise: analise de novo`);
  }
}

export function approveDispute(db: Db, id: string, analysisId: string | null) {
  db.transaction((tx) => {
    const dispute = readDispute(tx, id);
    if (dispute.status !== 'ready') throw new Error(`disputa ${id} está em "${dispute.status}" e não pode ser aprovada`);
    if (dispute.analysisId !== analysisId) throw new Error('a análise mudou desde que foi mostrada: revise de novo');
    if (!dispute.claims.some(isApproved)) throw new Error('nenhuma afirmação foi aprovada pela verificação');
    const { length } = defenseOf(dispute);
    if (length > STRIPE_TEXT_LIMIT) throw new Error(`a defesa tem ${length} caracteres, e o Stripe aceita até ${STRIPE_TEXT_LIMIT}: encurte as frases`);
    checkDates(dispute);
    record(tx, id, 'approved', { status: 'approved', error: null });
  }, exclusive);
}

const sending = new Set<string>();

export async function sendDispute(db: Db, id: string, bank: Bank) {
  if (sending.has(id)) throw new Error('a defesa já está sendo enviada');
  sending.add(id);
  try {
    await send(db, id, bank);
  } finally {
    sending.delete(id);
  }
}

async function send(db: Db, id: string, bank: Bank) {
  const dispute = readDispute(db, id);
  const { status, file } = dispute;
  if (status !== 'approved' || !file) throw new Error(`disputa ${id} está em "${status}" e não pode ser enviada`);
  const defense = defenseOf(dispute);
  try {
    if (!(await bank.alreadySent(id, defense))) {
      checkDates(dispute);
      await bank.send(id, file, defense);
    }
  } catch (error) {
    record(db, id, 'send_failed', { ...(error instanceof OutdatedAnalysisError && { status: 'ready' }), error: message(error) }, message(error));
    throw error;
  }
  record(db, id, 'sent', { status: 'sent', error: null });
}
