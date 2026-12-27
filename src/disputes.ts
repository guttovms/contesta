import { asc, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { claims, disputes, evidence, history, type OrderFile, orders } from './db/schema.ts';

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
