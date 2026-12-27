import { createInterface } from 'node:readline/promises';
import { disputes } from '../src/db/schema.ts';
import { analyzeDispute, approveDispute, canAnalyze, isOverdue, readDispute, sendDispute } from '../src/disputes.ts';
import { getServer } from '../src/server.ts';
import { stripeBank } from '../src/stripe/bank.ts';

process.loadEnvFile();
const { db, stripe, llm, findOrder } = getServer();

const safe = (text: string) => text.replace(/[\p{Cc}\p{Cf}]+/gu, ' ');

function show({ id, status, error, evidence, recommendation, claims }: ReturnType<typeof readDispute>) {
  console.log(`\n${id}: ${status}${error ? `\nErro: ${safe(error)}` : ''}`);
  for (const e of evidence) console.log(`${e.id} (${e.kind}, ${e.date}) ${safe(e.text)}`);
  console.log(`\nRecomendação: ${recommendation?.action ?? 'nenhuma'} ${recommendation?.missing.join('; ') ?? ''}`);
  for (const c of claims) console.log(`[${c.status}] ${safe(c.text)}${c.reason ? `\n    motivo: ${safe(c.reason)}` : ''}`);
}

async function review(id: string, yes: (question: string) => Promise<boolean>) {
  for (;;) {
    const dispute = readDispute(db, id);
    let { status } = dispute;
    show(dispute);

    if (canAnalyze(status) && isOverdue(dispute.dueBy)) return console.log(`\nO prazo venceu em ${dispute.dueBy}. Não dá mais para responder.`);
    if (status === 'ready' && dispute.claims.some((c) => c.status === 'ok') && (await yes('\nAprovar as afirmações com [ok]?'))) {
      approveDispute(db, id, dispute.analysisId);
      status = 'approved';
    }
    if (status === 'approved') {
      const pdf = dispute.file?.messages.length ? ', com a conversa inteira com o cliente em PDF' : '';
      if (!(await yes(`Enviar ao Stripe${pdf}? O envio é definitivo.`))) return;
      await sendDispute(db, id, stripeBank(stripe));
      return console.log('enviada');
    }
    const question = { analyzing: 'Já há uma análise em andamento. Começar outra no lugar dela?', ready: 'Analisar de novo?' }[status as string] ?? 'Analisar agora?';
    if (!canAnalyze(status) || !(await yes(question))) return;
    await analyzeDispute(db, id, llm, findOrder);
  }
}

const id = process.argv[2];
if (!id) {
  console.table(db.select({ id: disputes.id, order: disputes.orderId, status: disputes.status, dueBy: disputes.dueBy }).from(disputes).all());
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await review(id, async (question) => (await rl.question(`${question} (s/n) `)).trim().toLowerCase() === 's')
    .catch((error: Error) => {
      console.error(`Erro: ${safe(error.message)}`);
      process.exitCode = 1;
    })
    .finally(() => rl.close());
}
