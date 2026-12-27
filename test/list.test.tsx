import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { openDb } from '../src/db/index.ts';
import { listDisputes, receiveDispute, saveOrder, startAnalysis } from '../src/disputes.ts';
import { DisputeTable } from '../src/ui/dispute-table.tsx';
import { input, shipment } from './fixtures.ts';
import { answers, claim } from './helpers.ts';

it('shows the order, the amount, the deadline, the situation and the recommendation', async () => {
  const db = openDb(':memory:');
  const { today: _, ...file } = input({ shipments: [shipment([{}])] });
  saveOrder(db, file);
  receiveDispute(db, { id: 'du_1', paymentId: 'pi_1', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: null });
  await startAnalysis(db, 'du_1', answers([claim('Delivered on 2026-12-09.', 'delivered')]), async () => '1042')();
  const html = renderToStaticMarkup(<DisputeTable disputes={listDisputes(db)} />).replace(/\u00a0/g, ' ');
  for (const text of ['/disputes/du_1', 'Ceramic mug set', 'Jane Doe, pedido 1042', 'US$ 89,00', 'Sem prazo', 'Pronta para revisar', 'Contestar']) expect(html).toContain(text);
});
