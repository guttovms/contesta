import { loadCases } from '../evals/cases.ts';
import { saveOrder } from '../src/disputes.ts';
import { getServer } from '../src/server.ts';

process.loadEnvFile();
const found = loadCases().find((c) => c.id === process.argv[2]);
if (!found) throw new Error('uso: pnpm simulate <caso>, por exemplo pnpm simulate delivered-01');
const { db, stripe } = getServer();
const { today: _, ...file } = found.input;
saveOrder(db, file);
const payment = await stripe.paymentIntents.create({
  amount: Math.round(file.order.amount * 100),
  currency: 'usd',
  payment_method: 'pm_card_createDisputeProductNotReceived',
  automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
  confirm: true,
  metadata: { order_id: file.order.id },
});
console.log(`pagamento ${payment.id} criado para o pedido ${file.order.id}; a disputa chega pelo webhook`);
