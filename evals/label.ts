import { createInterface } from 'node:readline/promises';
import { loadCases } from './cases.ts';
import { claimKey } from './metrics.ts';
import { options, store } from './store.ts';

const { set, model } = options();
const files = store(set, model);
const { results } = files.run();
const labels = files.labels();
const rl = createInterface({ input: process.stdin, output: process.stdout });

const pending = loadCases().flatMap(({ id }) => {
  const analysis = results[id]?.analysis;
  return (analysis?.claims ?? []).map((claim, i) => ({ key: claimKey(id, i), claim, evidence: analysis!.evidence })).filter(({ key }) => !(key in labels));
});

for (const [i, { key, claim, evidence }] of pending.entries()) {
  console.log(`\n[${i + 1}/${pending.length}] ${key}\nFRASE: ${claim.text}\nPROVAS CITADAS:`);
  for (const id of new Set(claim.citations.map((c) => c.evidenceId))) {
    const e = evidence.find((x) => x.id === id);
    console.log(e ? `  ${e.id} (${e.kind}${e.from ? `, ${e.from}` : ''}, ${e.date}): ${e.text.replace(/\n/g, ' ')}` : `  ${id}: não existe`);
  }
  let answer = '';
  while (!['s', 'n', 'x'].includes(answer)) answer = (await rl.question('As provas sustentam a frase inteira? s = sim, n = não, x = sair: ')).trim().toLowerCase();
  if (answer === 'x') break;
  labels[key] = answer === 's';
  files.saveLabels(labels);
}
rl.close();
console.log(`${Object.keys(labels).length} frases classificadas`);
