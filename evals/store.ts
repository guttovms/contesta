import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { claudeCode, type Llm, ollama, twice } from '../src/llm/index.ts';
import { SETS } from './cases.ts';
import type { Labels, Results } from './metrics.ts';

const MODELS: Record<string, () => Llm> = {
  haiku: () => twice(claudeCode('claude-haiku-5-5')),
  sonnet: () => twice(claudeCode('claude-sonnet-5-6')),
  opus: () => twice(claudeCode('claude-opus-5-6')),
  fable: () => twice(claudeCode('claude-fable-5-2')),
  qwen: () => twice(ollama('qwen3:8b')),
};

export function options() {
  const { values } = parseArgs({ options: { set: { type: 'string', default: 'tuning' }, model: { type: 'string', default: 'qwen' } } });
  const set = SETS.find((s) => s === values.set);
  if (!set || !MODELS[values.model]) throw new Error(`use --set ${SETS.join('|')} e --model ${Object.keys(MODELS).join('|')}`);
  return { set, model: values.model, llm: MODELS[values.model] };
}

export type Run = { commit: string; results: Results };

const read = <T>(file: string, empty: T): T => (existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : empty);
const write = (file: string, data: unknown) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
};

export function store(set: string, model: string) {
  const file = (dir: string) => join(import.meta.dirname, dir, `${set}-${model}.json`);
  return {
    run: () => read<Run>(file('results'), { commit: '', results: {} }),
    saveRun: (run: Run) => write(file('results'), run),
    labels: () => read<Labels>(file('labels'), {}),
    saveLabels: (labels: Labels) => write(file('labels'), labels),
  };
}
