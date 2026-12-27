import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { approveDispute, type Bank, type IncomingDispute, listDisputes, readDispute, receiveDispute, record, saveOrder, sendDispute, startAnalysis } from '../src/disputes.ts';
import { type Llm, ProviderError } from '../src/llm/index.ts';
import { input, shipment } from './fixtures.ts';
import { answers, claim } from './helpers.ts';

const { today: _, ...file } = input({ shipments: [shipment([{}])] });
const incoming = (over: Partial<IncomingDispute> = {}): IncomingDispute => ({
  id: 'du_1',
  paymentId: 'pi_1',
  amount: 8900,
  currency: 'usd',
  reason: 'product_not_received',
  dueBy: '2999-01-01T00:00:00.000Z',
  ...over,
});
const good = answers([claim('Delivered on 2026-12-09.', 'delivered, ZIP 78701'), claim('Signed by Jane.', 'signed')]);
const bank = (over: Partial<Bank> = {}) => ({ alreadySent: vi.fn(async () => false), send: vi.fn(async () => {}), ...over });

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  saveOrder(db, file);
});
afterEach(() => {
  vi.useRealTimers();
});
const events = () => readDispute(db, 'du_1').history.map((h) => h.event);
const analyzeWith = async (llm: Llm, findOrder = async (): Promise<string | null> => '1042') => startAnalysis(db, 'du_1', llm, findOrder)();
const approve = () => approveDispute(db, 'du_1', readDispute(db, 'du_1').analysisId);

describe('receiveDispute', () => {
  it('saves a dispute once, even when Stripe repeats the event', () => {
    expect([receiveDispute(db, incoming()), receiveDispute(db, incoming())]).toEqual([true, false]);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'received', paymentId: 'pi_1', orderId: null });
    expect(events()).toEqual(['received']);
  });

  it('marks other reasons as unsupported', () => {
    receiveDispute(db, incoming({ reason: 'fraudulent' }));
    expect(readDispute(db, 'du_1').status).toBe('unsupported');
  });
});

describe('listDisputes', () => {
  it('puts the closest deadline first and the ones without a deadline last', async () => {
    receiveDispute(db, incoming({ id: 'none', dueBy: null }));
    receiveDispute(db, incoming({ id: 'late', dueBy: '2999-02-01T00:00:00.000Z' }));
    receiveDispute(db, incoming());
    await analyzeWith(good);
    expect(listDisputes(db).map((d) => [d.id, d.status, d.order?.order.product])).toEqual([
      ['du_1', 'ready', 'Ceramic mug set'],
      ['late', 'received', undefined],
      ['none', 'received', undefined],
    ]);
  });
});

describe('startAnalysis', () => {
  it('saves the order, the evidence, the recommendation and every claim', async () => {
    receiveDispute(db, incoming());
    await analyzeWith(good);
    await analyzeWith(good);
    const dispute = readDispute(db, 'du_1');
    expect(dispute).toMatchObject({ status: 'ready', orderId: '1042', file, recommendation: { action: 'contest', rule: 4 } });
    expect(dispute.evidence.map((e) => e.id)).toEqual(['E1', 'E2']);
    expect(dispute.claims.map((c) => c.status)).toEqual(['ok', 'blocked_by_code']);
  });

  it('keeps ten or more exhibits in the order of the case', async () => {
    const messages = Array.from({ length: 9 }, (_, i) => ({ date: `2026-12-0${i + 1}`, from: 'customer' as const, text: `Message ${i + 1}` }));
    saveOrder(db, { ...file, messages });
    receiveDispute(db, incoming());
    await analyzeWith(good);
    expect(readDispute(db, 'du_1').evidence.map((e) => e.id)).toEqual(Array.from({ length: 11 }, (_, i) => `E${i + 1}`));
  });

  it('keeps the reason of a failure and can run again', async () => {
    receiveDispute(db, incoming());
    await analyzeWith((async () => Promise.reject(new ProviderError('limite atingido'))) as unknown as Llm);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'error', orderId: '1042', error: 'limite atingido', claims: [] });
    await analyzeWith(good);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'ready', error: null });
  });

  it('keeps a dispute whose order cannot be found yet', async () => {
    receiveDispute(db, incoming());
    await analyzeWith(good, async () => Promise.reject(new Error('rede')));
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'error', error: 'rede' });
    await analyzeWith(good, async () => '9999');
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'error', error: 'pedido não encontrado: 9999' });
    await analyzeWith(good);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'ready', orderId: '1042' });
  });

  it.each([
    ['answers', good],
    ['fails', (async () => Promise.reject(new Error('tarde'))) as unknown as Llm],
  ])('drops an analysis that %s after a newer one was sent', async (_, late) => {
    receiveDispute(db, incoming());
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow = (async (...args: Parameters<Llm>) => gate.then(() => late(...args))) as unknown as Llm;
    const old = analyzeWith(slow);
    await analyzeWith(good);
    approve();
    await sendDispute(db, 'du_1', bank());
    const sent = readDispute(db, 'du_1');
    release();
    await old;
    expect(readDispute(db, 'du_1')).toEqual(sent);
  });
});

describe('approveDispute', () => {
  it('needs an analysis, a verified claim and time left', async () => {
    receiveDispute(db, incoming());
    expect(approve).toThrow('não pode ser aprovada');
    await analyzeWith(answers([claim('Signed by Jane.', 'signed')]));
    expect(approve).toThrow('nenhuma afirmação');

    receiveDispute(db, incoming({ id: 'du_2', dueBy: '2020-01-01T00:00:00.000Z' }));
    await startAnalysis(db, 'du_2', good, async () => '1042')();
    expect(() => approveDispute(db, 'du_2', readDispute(db, 'du_2').analysisId)).toThrow('o prazo venceu');
  });

  it('refuses a defense longer than Stripe accepts, while it can still be edited', async () => {
    receiveDispute(db, incoming());
    await analyzeWith(answers([claim('a'.repeat(20_001), 'delivered')]));
    expect(approve).toThrow('20001 caracteres');
    expect(readDispute(db, 'du_1').status).toBe('ready');
    await analyzeWith(answers([claim('a'.repeat(20_000), 'delivered')]));
    approve();
  });

  it('refuses claims that changed after they were shown', async () => {
    receiveDispute(db, incoming());
    await analyzeWith(good);
    const { analysisId } = readDispute(db, 'du_1');
    await analyzeWith(good);
    expect(() => approveDispute(db, 'du_1', analysisId)).toThrow('a análise mudou');
    expect(readDispute(db, 'du_1').status).toBe('ready');
  });
});

describe('sendDispute', () => {
  const approved = async () => {
    receiveDispute(db, incoming());
    await analyzeWith(good);
    approve();
  };

  it('never sends before the approval', async () => {
    receiveDispute(db, incoming());
    await analyzeWith(good);
    const stripe = bank();
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    expect(stripe.send).not.toHaveBeenCalled();
  });

  it('sends only the verified claims, once, with the order that was analyzed', async () => {
    await approved();
    saveOrder(db, { ...file, shipments: [] });
    const stripe = bank();
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.send).toHaveBeenCalledExactlyOnceWith('du_1', file, 'Delivered on 2026-12-09.');
    expect(readDispute(db, 'du_1').status).toBe('sent');
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    await expect(analyzeWith(good)).rejects.toThrow('não pode ser analisada');
  });

  it('stays approved after a failure and does not send twice when Stripe already has it', async () => {
    await approved();
    await expect(sendDispute(db, 'du_1', bank({ send: async () => Promise.reject(new Error('rede')) }))).rejects.toThrow('rede');
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'approved', error: 'rede' });
    const stripe = bank({ alreadySent: vi.fn(async () => true) });
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.alreadySent).toHaveBeenCalledWith('du_1', 'Delivered on 2026-12-09.');
    expect(stripe.send).not.toHaveBeenCalled();
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'sent', error: null });
    expect(events()).toEqual(['received', 'analysis_started', 'order_found', 'analyzed', 'approved', 'send_failed', 'sent']);
  });

  it('refuses a second sending while the first one is running', async () => {
    await approved();
    let finish = () => {};
    const slow = bank({ send: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) });
    const first = sendDispute(db, 'du_1', slow);
    await vi.waitFor(() => expect(slow.send).toHaveBeenCalled());
    const second = bank();
    await expect(sendDispute(db, 'du_1', second)).rejects.toThrow('já está sendo enviada');
    expect(second.send).not.toHaveBeenCalled();
    finish();
    await first;
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'sent', error: null });
    expect(events()).not.toContain('send_failed');
  });

  it('does not undo a sending that was already recorded', async () => {
    await approved();
    const fails = bank({
      send: async () => {
        record(db, 'du_1', 'sent', { status: 'sent' });
        throw new Error('já enviada');
      },
    });
    await expect(sendDispute(db, 'du_1', fails)).rejects.toThrow('já enviada');
    expect(readDispute(db, 'du_1').status).toBe('sent');
  });

  it('asks for a new analysis when the promised date passes before the approval or the sending', async () => {
    const at = (day: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${day}T12:00:00`) });
    saveOrder(db, { ...file, shipments: [shipment([{ date: '2026-12-08', status: 'in_transit', text: 'Departed' }])] });
    at('2026-12-12');
    receiveDispute(db, incoming());
    await analyzeWith(answers([claim('In transit.', 'in transit')]));
    expect(readDispute(db, 'du_1').recommendation?.rule).toBe(7);
    approve();
    at('2026-12-13');
    const stripe = bank();
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('analise de novo');
    expect(stripe.send).not.toHaveBeenCalled();
    expect(readDispute(db, 'du_1').status).toBe('ready');
    expect(approve).toThrow('analise de novo');
  });
});
