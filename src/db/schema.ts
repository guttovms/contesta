import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { CheckedClaim } from '../analyze.ts';
import type { DisputeInput, Evidence } from '../core/evidence.ts';
import type { Recommendation } from '../core/recommend.ts';

export type OrderFile = Omit<DisputeInput, 'today'>;

export const STATUSES = ['received', 'analyzing', 'ready', 'approved', 'sent', 'error', 'unsupported'] as const;

export const orders = sqliteTable('orders', {
  id: text().primaryKey(),
  file: text({ mode: 'json' }).$type<OrderFile>().notNull(),
});

export const disputes = sqliteTable('disputes', {
  id: text().primaryKey(),
  paymentId: text(),
  orderId: text().references(() => orders.id),
  amount: integer().notNull(),
  currency: text().notNull(),
  reason: text().notNull(),
  dueBy: text(),
  status: text({ enum: STATUSES }).notNull(),
  analysisId: text(),
  file: text({ mode: 'json' }).$type<OrderFile>(),
  recommendation: text({ mode: 'json' }).$type<Recommendation>(),
  error: text(),
});

const disputeId = () =>
  text()
    .notNull()
    .references(() => disputes.id);

export const evidence = sqliteTable(
  'evidence',
  {
    disputeId: disputeId(),
    id: text().notNull(),
    kind: text().$type<Evidence['kind']>().notNull(),
    from: text().$type<NonNullable<Evidence['from']>>(),
    date: text().notNull(),
    text: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.disputeId, t.id] })],
);

export const claims = sqliteTable(
  'claims',
  {
    disputeId: disputeId(),
    position: integer().notNull(),
    text: text().notNull(),
    citations: text({ mode: 'json' }).$type<CheckedClaim['citations']>().notNull(),
    status: text().$type<CheckedClaim['status']>().notNull(),
    reason: text(),
  },
  (t) => [primaryKey({ columns: [t.disputeId, t.position] })],
);

export const history = sqliteTable('history', {
  id: integer().primaryKey({ autoIncrement: true }),
  disputeId: disputeId(),
  at: text().notNull(),
  event: text().notNull(),
  detail: text(),
});
