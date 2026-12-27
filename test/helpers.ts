import type { Llm } from '../src/llm/index.ts';
import { defenseSchema, factsSchema } from '../src/llm/prompts.ts';

export const claim = (text: string, quote: string) => ({ text, citations: [{ evidence_id: 'E2', quote }] });

export const answers = (claims: object[], supported = true) =>
  (async (schema: unknown) => {
    if (schema === factsSchema) return { facts: [] };
    if (schema === defenseSchema) return { claims };
    return { supported, reason: supported ? '' : 'não sustenta' };
  }) as unknown as Llm;
