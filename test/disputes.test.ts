import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { analyzeDispute, approveDispute, type Bank, type IncomingDispute, readDispute, receiveDispute, saveOrder, sendDispute } from '../src/disputes.ts';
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

const bank = (over: Partial<Bank> = {}) => ({ alreadySent: vi.fn(async () => false), send: vi.fn(async () => {}), ...over });

describe('approveDispute', () => {
  it('needs an analysis, a verified claim and time left', async () => {
    receiveDispute(db, incoming());
    expect(() => approveDispute(db, 'du_1')).toThrow('não pode ser aprovada');
    await analyzeDispute(db, 'du_1', writes(claim('Signed by Jane.', 'signed')));
    expect(() => approveDispute(db, 'du_1')).toThrow('nenhuma afirmação');

    receiveDispute(db, incoming({ id: 'du_2', dueBy: '2020-01-01T00:00:00.000Z' }));
    await analyzeDispute(db, 'du_2', good);
    expect(() => approveDispute(db, 'du_2')).toThrow('o prazo venceu');
  });
});

describe('sendDispute', () => {
  const approved = async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    approveDispute(db, 'du_1');
  };

  it('never sends before the approval', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    const stripe = bank();
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    expect(stripe.send).not.toHaveBeenCalled();
  });

  it('sends only the verified claims, once', async () => {
    await approved();
    const stripe = bank();
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.send).toHaveBeenCalledExactlyOnceWith('du_1', file, 'Delivered on 2026-12-09.');
    expect(readDispute(db, 'du_1').status).toBe('sent');
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    await expect(analyzeDispute(db, 'du_1', good)).rejects.toThrow('não pode ser analisada');
  });

  it('stays approved after a failure and does not send twice when Stripe already has it', async () => {
    await approved();
    await expect(sendDispute(db, 'du_1', bank({ send: async () => Promise.reject(new Error('rede')) }))).rejects.toThrow('rede');
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'approved', error: 'rede' });
    const stripe = bank({ alreadySent: async () => true });
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.send).not.toHaveBeenCalled();
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'sent', error: null });
    expect(events()).toEqual(['received', 'analysis_started', 'analyzed', 'approved', 'send_failed', 'sent']);
  });
});
