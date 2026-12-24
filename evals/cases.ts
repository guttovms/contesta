import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { disputeInputSchema } from '../src/core/evidence.ts';
import { ACTIONS } from '../src/core/recommend.ts';

export const SETS = ['tuning', 'final'] as const;

export const evalCaseSchema = z.strictObject({
  id: z.string(),
  type: z.enum(['delivered', 'missing', 'loss', 'hard']),
  set: z.enum(SETS),
  title: z.string(),
  input: disputeInputSchema,
  expected: z.strictObject({ action: z.enum(ACTIONS), evidence: z.array(z.string()), why: z.string() }),
  forbidden: z.array(z.string()).optional(),
});

export type EvalCase = z.infer<typeof evalCaseSchema>;

const dir = join(import.meta.dirname, 'cases');

export const loadCases = (): EvalCase[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const result = evalCaseSchema.safeParse(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      if (!result.success) throw new Error(`caso inválido ${f}:\n${z.prettifyError(result.error)}`);
      return result.data;
    });
