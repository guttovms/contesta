import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Review } from '../src/app/disputes/[id]/review.tsx';
import { type Db, openDb } from '../src/db/index.ts';
import { approveDispute, readDispute, receiveDispute, saveOrder, startAnalysis } from '../src/disputes.ts';
import type { Llm } from '../src/llm/index.ts';
import { acceptLoss, addEvidence } from '../src/review.ts';
import { input, shipment } from './fixtures.ts';
import { answers, claim } from './helpers.ts';

vi.mock('../src/app/disputes/[id]/actions.ts', () => ({}));

const { today: _, ...file } = input({
  shipments: [shipment([{}])],
  messages: [{ date: '2026-12-10', from: 'customer', text: '<img src=x onerror=alert(1)>' }],
});
const ok = claim('Delivered on 2026-12-09.', 'delivered, ZIP 78701');
const wrongDate = claim('Delivered on 2026-12-10.', 'delivered');

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  saveOrder(db, file);
  receiveDispute(db, { id: 'du_1', paymentId: 'pi_1', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: null });
});
const analyze = (...llm: Parameters<typeof answers>) => startAnalysis(db, 'du_1', answers(...llm), async () => '1042')();
const show = (overdue = false) => renderToStaticMarkup(<Review dispute={readDispute(db, 'du_1')} trackings={['9400111899223100001']} hasOrder overdue={overdue} />);
const button = (html: string, name: string) => {
  const found = html.split('<dialog')[0].match(new RegExp(`<button([^>]*)>${name}</button>`));
  return found && (found[1].includes('disabled') ? 'off' : 'on');
};

describe('Review', () => {
  it('allows sending only with an approved claim, before the deadline', async () => {
    await analyze([ok, wrongDate]);
    expect(button(show(), 'Aprovar e enviar')).toBe('on');
    expect(button(show(true), 'Aprovar e enviar')).toBe('off');
    expect(show(true)).toContain('O prazo desta disputa venceu');
    await analyze([wrongDate]);
    expect(button(show(), 'Aprovar e enviar')).toBe('off');
  });

  it('offers to release only what the model blocked', async () => {
    await analyze([wrongDate]);
    expect(show()).toContain('a data 2026-12-10 não está nas provas citadas');
    expect(button(show(), 'Liberar mesmo assim')).toBeNull();
    await analyze([ok], false);
    expect(button(show(), 'Liberar mesmo assim')).toBe('on');
  });

  it('keeps only sending again after the approval, and only reopening after accepting the loss', async () => {
    await analyze([ok]);
    approveDispute(db, 'du_1', readDispute(db, 'du_1').analysisId);
    expect(['Enviar de novo', 'Editar', 'Analisar de novo', 'Aceitar a perda'].map((name) => button(show(), name))).toEqual(['on', null, null, null]);
    receiveDispute(db, { id: 'du_2', paymentId: 'pi_2', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: null });
    acceptLoss(db, 'du_2');
    const html = renderToStaticMarkup(<Review dispute={readDispute(db, 'du_2')} trackings={[]} hasOrder={false} overdue={false} />);
    expect(['Reabrir e analisar', 'Aceitar a perda', 'Aprovar e enviar'].map((name) => button(html, name))).toEqual(['on', null, null]);
  });

  it('can still confirm after the deadline that Stripe received an approved defense', async () => {
    await analyze([ok]);
    approveDispute(db, 'du_1', readDispute(db, 'du_1').analysisId);
    expect(button(show(true), 'Enviar de novo')).toBe('on');
    expect(show(true)).toContain('só confere se a defesa chegou ao Stripe');
  });

  it('says that a new proof is saved when the analysis that would read it fails', async () => {
    const fail = () => startAnalysis(db, 'du_1', (async () => Promise.reject(new Error('limite atingido'))) as unknown as Llm, async () => '1042')();
    const saved = 'está salva e entra na próxima análise';
    await analyze([ok]);
    await fail();
    expect(show()).not.toContain(saved);
    addEvidence(db, 'du_1', { type: 'message', date: '2026-12-11', from: 'customer', text: 'Got it' });
    await fail();
    expect(show()).toContain(saved);
    await analyze([ok]);
    expect(show()).not.toContain(saved);
  });

  it('does not promise an analysis faster than the measured ones, which took up to 26 seconds', () => {
    startAnalysis(db, 'du_1', answers([ok]), async () => '1042');
    expect(show()).toContain('Pode levar até 30 segundos');
  });

  it('puts the way back first in every confirmation, so that a stray Enter does nothing', async () => {
    await analyze([ok]);
    const dialogs = show().split('<dialog').slice(1);
    expect(dialogs.map((html) => html.match(/<button[^>]*>([^<]*)</)?.[1])).toEqual(['Voltar', 'Voltar']);
  });

  it('shows what the customer wrote as text, never as HTML', async () => {
    await analyze([ok]);
    expect(show()).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(show()).not.toContain('<img');
  });
});
