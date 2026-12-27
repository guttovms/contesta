import { createInterface } from 'node:readline/promises';
import { disputes } from '../src/db/schema.ts';
import { analyzeDispute, approveDispute, readDispute, sendDispute } from '../src/disputes.ts';
import { getServer } from '../src/server.ts';
import { stripeBank } from '../src/stripe/bank.ts';

process.loadEnvFile();
const { db, stripe, llm } = getServer();
const id = process.argv[2];

if (!id) {
  console.table(db.select({ id: disputes.id, order: disputes.orderId, status: disputes.status, dueBy: disputes.dueBy }).from(disputes).all());
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const yes = async (question: string) => (await rl.question(`${question} (s/n) `)).trim().toLowerCase() === 's';

  if (['received', 'analyzing', 'error'].includes(readDispute(db, id).status) && (await yes('Analisar agora?'))) await analyzeDispute(db, id, llm);
  const dispute = readDispute(db, id);
  console.log(`\n${id}: ${dispute.status}${dispute.error ? `\nErro: ${dispute.error}` : ''}`);
  for (const e of dispute.evidence) console.log(`${e.id} (${e.kind}, ${e.date}) ${e.text.replace(/\n/g, ' ')}`);
  console.log(`\nRecomendação: ${dispute.recommendation?.action ?? 'nenhuma'} ${dispute.recommendation?.missing.join('; ') ?? ''}`);
  for (const c of dispute.claims) console.log(`[${c.status}] ${c.text}${c.reason ? `\n    motivo: ${c.reason}` : ''}`);

  if (dispute.status === 'ready' && dispute.claims.some((c) => c.status === 'ok') && (await yes('\nAprovar as afirmações com [ok]?'))) approveDispute(db, id);
  if (readDispute(db, id).status === 'approved' && (await yes(`Enviar ao Stripe${dispute.file?.messages.length ? ', com a conversa inteira com o cliente em PDF' : ''}? O envio é definitivo.`))) {
    await sendDispute(db, id, stripeBank(stripe));
    console.log('enviada');
  }
  rl.close();
}
