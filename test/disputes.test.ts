import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { type IncomingDispute, readDispute, receiveDispute, saveOrder } from '../src/disputes.ts';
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
