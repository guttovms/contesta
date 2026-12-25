import { execFileSync } from 'node:child_process';
import { analyze } from '../src/analyze.ts';
import { InvalidOutputError } from '../src/llm/index.ts';
import { loadCases } from './cases.ts';
import { measure } from './metrics.ts';
import { options, store } from './store.ts';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const { set, model, llm: createLlm } = options();
const files = store(set, model);
const run = files.run();
const commit = git('log', '-1', '--format=%h', '--', 'src', 'evals/cases');
const cases = loadCases().filter((c) => c.set === set);
const pending = cases.filter((c) => !run.results[c.id]);

if (set === 'final' && pending.length) {
  if (git('status', '--porcelain', '--', 'src', 'evals/cases')) throw new Error('faça o commit de src e evals/cases antes da medição final');
  if (run.commit && run.commit !== commit) throw new Error(`a medição final começou no commit ${run.commit}, e o código mudou para ${commit}`);
}
run.commit = commit;

const llm = createLlm();
for (const c of pending) {
  const start = Date.now();
  try {
    const analysis = await analyze(c.input, llm);
    run.results[c.id] = { ms: Date.now() - start, analysis };
  } catch (error) {
    if (!(error instanceof InvalidOutputError)) throw error;
    run.results[c.id] = { ms: Date.now() - start, error: error.message };
  }
  files.saveRun(run);
  const { analysis, error } = run.results[c.id];
  console.log(`${c.id}  esperado ${c.expected.action}, veio ${analysis ? `${analysis.recommendation.action} (regra ${analysis.recommendation.rule})` : error}`);
}

console.log(measure(cases, run.results, files.labels()));
