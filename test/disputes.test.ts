import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { analyzeDispute, type IncomingDispute, readDispute, receiveDispute, saveOrder } from '../src/disputes.ts';
import { type Llm, ProviderError } from '../src/llm/index.ts';
import { defenseSchema } from '../src/llm/prompts.ts';
import { input, shipment } from './fixtures.ts';

const { today: _, ...file } = input({ shipments: [shipment([{}])] });
const incoming = (over: Partial<IncomingDispute> = {}): IncomingDispute => ({
  id: 'du_1',
  orderId: '1042',
  amount: 8900,
  currency: 'usd',
  reason: 'product_not_received',
  dueBy: '2999-01-01T00:00:00.000Z',
  ...over,
});

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  saveOrder(db, file);
});
const events = () => readDispute(db, 'du_1').history.map((h) => h.event);

describe('receiveDispute', () => {
  it('saves a dispute once, even when Stripe repeats the event', () => {
    expect([receiveDispute(db, incoming()), receiveDispute(db, incoming())]).toEqual([true, false]);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'received', orderId: '1042', file });
    expect(events()).toEqual(['received']);
  });

  it('keeps a dispute without a known order, and marks other reasons as unsupported', () => {
    receiveDispute(db, incoming({ orderId: '9999' }));
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'received', orderId: null, history: [{ detail: 'pedido não encontrado: 9999' }] });
    receiveDispute(db, incoming({ id: 'du_2', reason: 'fraudulent' }));
    expect(readDispute(db, 'du_2').status).toBe('unsupported');
  });
});

const claim = (text: string, quote: string) => ({ text, citations: [{ evidence_id: 'E2', quote }] });
const writes = (...claims: object[]) => (async (schema: unknown) => (schema === defenseSchema ? { claims } : { supported: true, reason: '' })) as unknown as Llm;
const good = writes(claim('Delivered on 2026-12-09.', 'delivered, ZIP 78701'), claim('Signed by Jane.', 'signed'));

describe('analyzeDispute', () => {
  it('saves the evidence, the recommendation and every claim', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    await analyzeDispute(db, 'du_1', good);
    const dispute = readDispute(db, 'du_1');
    expect(dispute).toMatchObject({ status: 'ready', recommendation: { action: 'contest', rule: 4 } });
    expect(dispute.evidence.map((e) => e.id)).toEqual(['E1', 'E2']);
    expect(dispute.claims.map((c) => c.status)).toEqual(['ok', 'blocked_by_code']);
  });

  it('keeps the reason of a failure and can run again', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', (async () => Promise.reject(new ProviderError('limite atingido'))) as unknown as Llm);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'error', error: 'limite atingido', claims: [] });
    await analyzeDispute(db, 'du_1', good);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'ready', error: null });
  });

  it('refuses a dispute without an order', async () => {
    receiveDispute(db, incoming({ orderId: null }));
    await expect(analyzeDispute(db, 'du_1', good)).rejects.toThrow('não tem pedido');
  });
});
