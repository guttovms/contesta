import { asc, eq } from 'drizzle-orm';
import { analyze } from './analyze.ts';
import type { Db } from './db/index.ts';
import { claims, disputes, evidence, history, type OrderFile, orders } from './db/schema.ts';
import type { Llm } from './llm/index.ts';

export type IncomingDispute = Pick<typeof disputes.$inferSelect, 'id' | 'orderId' | 'amount' | 'currency' | 'reason' | 'dueBy'>;

type Change = Partial<Pick<typeof disputes.$inferInsert, 'status' | 'recommendation' | 'error'>>;

function record(db: Pick<Db, 'insert' | 'update'>, id: string, event: string, change: Change, detail: string | null = null) {
  if (Object.keys(change).length) db.update(disputes).set(change).where(eq(disputes.id, id)).run();
  db.insert(history).values({ disputeId: id, at: new Date().toISOString(), event, detail }).run();
}

export const saveOrder = (db: Db, file: OrderFile) =>
  db.insert(orders).values({ id: file.order.id, file }).onConflictDoUpdate({ target: orders.id, set: { file } }).run();

export function receiveDispute(db: Db, incoming: IncomingDispute): boolean {
  const known = incoming.orderId !== null && db.select().from(orders).where(eq(orders.id, incoming.orderId)).get();
  const status = incoming.reason === 'product_not_received' ? 'received' : 'unsupported';
  return db.transaction((tx) => {
    const { changes } = tx
      .insert(disputes)
      .values({ ...incoming, orderId: known ? incoming.orderId : null, status })
      .onConflictDoNothing()
      .run();
    if (changes) record(tx, incoming.id, 'received', {}, known ? null : `pedido não encontrado: ${incoming.orderId ?? 'sem order_id'}`);
    return changes > 0;
  });
}

export function readDispute(db: Db, id: string) {
  const dispute = db.select().from(disputes).where(eq(disputes.id, id)).get();
  if (!dispute) throw new Error(`disputa ${id} não encontrada`);
  const order = dispute.orderId ? db.select().from(orders).where(eq(orders.id, dispute.orderId)).get() : undefined;
  return {
    ...dispute,
    file: order?.file ?? null,
    evidence: db.select().from(evidence).where(eq(evidence.disputeId, id)).all(),
    claims: db.select().from(claims).where(eq(claims.disputeId, id)).orderBy(asc(claims.position)).all(),
    history: db.select().from(history).where(eq(history.disputeId, id)).orderBy(asc(history.id)).all(),
  };
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const today = () => new Intl.DateTimeFormat('en-CA').format(new Date());

export async function analyzeDispute(db: Db, id: string, llm: Llm) {
  const { status, file } = readDispute(db, id);
  if (!['received', 'analyzing', 'ready', 'error'].includes(status)) throw new Error(`disputa ${id} está em "${status}" e não pode ser analisada`);
  if (!file) throw new Error(`disputa ${id} não tem pedido`);
  record(db, id, 'analysis_started', { status: 'analyzing', error: null });
  try {
    const result = await analyze({ ...file, today: today() }, llm);
    db.transaction((tx) => {
      tx.delete(evidence).where(eq(evidence.disputeId, id)).run();
      tx.delete(claims).where(eq(claims.disputeId, id)).run();
      tx.insert(evidence).values(result.evidence.map((e) => ({ ...e, disputeId: id }))).run();
      if (result.claims.length) tx.insert(claims).values(result.claims.map((c, position) => ({ ...c, disputeId: id, position }))).run();
      record(tx, id, 'analyzed', { status: 'ready', recommendation: result.recommendation }, result.recommendation.action);
    });
  } catch (error) {
    record(db, id, 'analysis_failed', { status: 'error', error: message(error) }, message(error));
  }
}

export type Bank = {
  alreadySent: (disputeId: string) => Promise<boolean>;
  send: (disputeId: string, file: OrderFile, defense: string) => Promise<void>;
};

function checkDeadline(dueBy: string | null) {
  if (dueBy && new Date(dueBy) <= new Date()) throw new Error(`o prazo venceu em ${dueBy}`);
}

export function approveDispute(db: Db, id: string) {
  const { status, claims, dueBy } = readDispute(db, id);
  if (status !== 'ready') throw new Error(`disputa ${id} está em "${status}" e não pode ser aprovada`);
  if (!claims.some((c) => c.status === 'ok')) throw new Error('nenhuma afirmação foi aprovada pela verificação');
  checkDeadline(dueBy);
  record(db, id, 'approved', { status: 'approved' });
}

export async function sendDispute(db: Db, id: string, bank: Bank) {
  const { status, file, claims, dueBy } = readDispute(db, id);
  if (status !== 'approved' || !file) throw new Error(`disputa ${id} está em "${status}" e não pode ser enviada`);
  try {
    if (!(await bank.alreadySent(id))) {
      checkDeadline(dueBy);
      await bank.send(id, file, claims.filter((c) => c.status === 'ok').map((c) => c.text).join('\n\n'));
    }
  } catch (error) {
    record(db, id, 'send_failed', { error: message(error) }, message(error));
    throw error;
  }
  record(db, id, 'sent', { status: 'sent', error: null });
}
