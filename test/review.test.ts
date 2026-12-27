import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { approveDispute, readDispute, receiveDispute, saveOrder, sendDispute, startAnalysis } from '../src/disputes.ts';
import type { Llm } from '../src/llm/index.ts';
import { acceptLoss, addEvidence, additionSchema, editClaim, releaseClaim } from '../src/review.ts';
import { input, shipment } from './fixtures.ts';
import { answers, claim } from './helpers.ts';

const { today: _, ...file } = input({ shipments: [shipment([{}])] });
const delivered = [claim('Delivered on 2026-12-09.', 'delivered, ZIP 78701'), claim('Left on 2026-12-09.', 'Front porch')];

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  saveOrder(db, file);
  receiveDispute(db, { id: 'du_1', paymentId: 'pi_1', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: null });
});
const read = () => readDispute(db, 'du_1');
const analyze = async (llm: Llm = answers(delivered)) => startAnalysis(db, 'du_1', llm, async () => '1042')();
const shown = (position: number) => ({ analysisId: read().analysisId, position });

describe('editClaim', () => {
  it('checks the new text again and keeps the old one in the history', async () => {
    await analyze();
    await editClaim(db, 'du_1', shown(0), { text: 'Delivered.', evidenceIds: ['E2'] }, answers([]));
    expect(read().claims[0]).toMatchObject({ text: 'Delivered.', status: 'ok' });
    expect(read().history.at(-1)).toMatchObject({ event: 'claim_edited', detail: 'antes: Delivered on 2026-12-09.' });
    await editClaim(db, 'du_1', shown(0), { text: 'Delivered on 2026-12-10.', evidenceIds: ['E2'] }, answers([]));
    expect(read().claims[0]).toMatchObject({ status: 'blocked_by_code', reason: 'a data 2026-12-10 não está nas provas citadas' });
  });

  it('can repair a claim whose quote does not exist', async () => {
    await analyze(answers([claim('Delivered.', 'signed by Jane')]));
    expect(read().claims[0].status).toBe('blocked_by_code');
    await editClaim(db, 'du_1', shown(0), { text: 'Delivered on 2026-12-09.', evidenceIds: ['E1', 'E2'] }, answers([]));
    const [edited] = read().claims;
    expect(edited.status).toBe('ok');
    expect(edited.citations).toEqual(read().evidence.map((e) => ({ evidenceId: e.id, quote: e.text })));
  });

  it('makes an approval of the old text impossible', async () => {
    await analyze();
    const before = read().analysisId;
    await editClaim(db, 'du_1', shown(0), { text: 'Delivered.', evidenceIds: ['E2'] }, answers([]));
    expect(() => approveDispute(db, 'du_1', before)).toThrow('a análise mudou');
  });

  it('does not change a dispute that was approved while the text was being checked', async () => {
    await analyze();
    const slow = (async () => {
      approveDispute(db, 'du_1', read().analysisId);
      return { supported: true, reason: '' };
    }) as unknown as Llm;
    await expect(editClaim(db, 'du_1', shown(0), { text: 'Delivered.', evidenceIds: ['E2'] }, slow)).rejects.toThrow('não pode ser mudada');
    expect(read().claims[0].text).toBe('Delivered on 2026-12-09.');
  });
});

describe('releaseClaim', () => {
  it('releases what the model blocked, and the released claim is sent', async () => {
    await analyze(answers(delivered, false));
    expect(() => approveDispute(db, 'du_1', read().analysisId)).toThrow('nenhuma afirmação');
    releaseClaim(db, 'du_1', shown(1));
    expect(read().history.at(-1)).toMatchObject({ event: 'claim_released', detail: 'Left on 2026-12-09.' });
    approveDispute(db, 'du_1', read().analysisId);
    let sent = '';
    await sendDispute(db, 'du_1', { alreadySent: async () => false, send: async (_id, _file, defense) => void (sent = defense) });
    expect(sent).toBe('Left on 2026-12-09.');
  });

  it('never releases what the code blocked', async () => {
    await analyze(answers([claim('Delivered on 2026-12-10.', 'delivered')]));
    expect(() => releaseClaim(db, 'du_1', shown(0))).toThrow('só frases bloqueadas pelo modelo');
  });
});

describe('acceptLoss', () => {
  it('closes the dispute here, and a new analysis reopens it', async () => {
    await analyze();
    acceptLoss(db, 'du_1');
    expect(read().status).toBe('accepted');
    expect(() => approveDispute(db, 'du_1', read().analysisId)).toThrow('não pode ser aprovada');
    await analyze();
    expect(read().status).toBe('ready');
  });

  it('is refused after the approval', async () => {
    await analyze();
    approveDispute(db, 'du_1', read().analysisId);
    expect(() => acceptLoss(db, 'du_1')).toThrow('não pode ser aceita');
  });
});

describe('addEvidence', () => {
  it('refuses a tracking number that the order already has, and dates that have not come yet', async () => {
    await analyze();
    const refused = [
      [{ type: 'shipment', carrier: 'USPS', tracking: '9400111899223100001', shippedAt: '2026-12-10' }, 'já está neste pedido'],
      [{ type: 'shipment', carrier: 'UPS', tracking: '1Z999AA10199900011', shippedAt: '2999-12-10' }, '2999-12-10 ainda não chegou'],
      [{ type: 'event', tracking: '9400111899223100001', date: '2999-12-09', status: 'delivered', zip: '78701', text: 'Delivered' }, '2999-12-09 ainda não chegou'],
      [{ type: 'message', date: '2999-12-09', from: 'customer', text: 'Hi' }, '2999-12-09 ainda não chegou'],
      [{ type: 'refund', date: '2999-12-09', amount: 89 }, '2999-12-09 ainda não chegou'],
    ] as const;
    for (const [addition, reason] of refused) expect(() => addEvidence(db, 'du_1', additionSchema.parse(addition))).toThrow(reason);
    expect(read().history.map((h) => h.event)).not.toContain('evidence_added');
  });

  it.each([
    [{ type: 'shipment', carrier: 'UPS', tracking: '1Z999AA10199900011', shippedAt: '2026-12-10' }, 'gather', 'UPS tracking 1Z999AA10199900011'],
    [{ type: 'event', tracking: '9400111899223100001', date: '2026-12-11', status: 'returned', zip: null, text: 'Returned' }, 'accept', '2026-12-11: returned'],
    [{ type: 'message', date: '2026-12-11', from: 'customer', text: 'Where is it?' }, 'contest', 'Where is it?'],
    [{ type: 'refund', date: '2026-12-11', amount: 89 }, 'contest', 'Refund of USD 89.00'],
  ])('is used by the next analysis: %j', async (addition, action, text) => {
    await analyze();
    addEvidence(db, 'du_1', additionSchema.parse(addition));
    await analyze();
    expect(read().recommendation?.action).toBe(action);
    expect(read().evidence.map((e) => e.text).join('\n')).toContain(text);
    expect(read().history.map((h) => h.event)).toContain('evidence_added');
  });

  it('refuses an unknown tracking number and a dispute that was sent', async () => {
    await analyze();
    const event = additionSchema.parse({ type: 'event', tracking: 'X', date: '2026-12-11', status: 'lost', zip: null, text: 'Lost' });
    expect(() => addEvidence(db, 'du_1', event)).toThrow('não é deste pedido');
    approveDispute(db, 'du_1', read().analysisId);
    expect(() => addEvidence(db, 'du_1', additionSchema.parse({ type: 'refund', date: '2026-12-11', amount: 1 }))).toThrow('não aceita provas agora');
  });
});
