import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildEvidence } from '../src/core/evidence.ts';
import { loadCases } from './cases.ts';

const ACTION = { contest: 'Contestar', gather: 'Buscar mais provas', accept: 'Aceitar a perda' };
const file = join(import.meta.dirname, 'REVIEW.md');

const cases = loadCases().map((c) =>
  [
    `## ${c.id}: ${c.title}`,
    `Hoje: ${c.input.today}`,
    ...buildEvidence(c.input).map((e) => `- **${e.id}** ${e.kind}${e.from ? ` (${e.from})` : ''} ${e.date}: ${e.text.replace(/\n/g, ' ')}`),
    `\n**Esperado:** ${ACTION[c.expected.action]}. ${c.expected.why}`,
    ...(c.expected.evidence.length ? [`**Provas essenciais:** ${c.expected.evidence.join(', ')}`] : []),
    ...(c.forbidden ? [`**Não pode aparecer na defesa:** ${c.forbidden.join('; ')}`] : []),
    '\n**Revisão:** [ ] concordo',
  ].join('\n'),
);

writeFileSync(file, `# Gabarito para revisão\n\n${cases.join('\n\n')}\n`);
console.log(`${cases.length} casos em ${file}`);
