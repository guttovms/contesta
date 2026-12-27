import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { anthropicApi, claudeCode, type Llm, twice } from './llm/index.ts';

const MODELS = { sonnet: 'claude-sonnet-5-6', haiku: 'claude-haiku-5-5' };

const schema = z
  .object({
    LLM_PROVIDER: z.enum(['plan', 'api'], 'use plan ou api').default('plan'),
    LLM_MODEL: z.enum(['sonnet', 'haiku'], 'use sonnet ou haiku').default('sonnet'),
    ANTHROPIC_API_KEY: z.string().optional(),
    STRIPE_SECRET_KEY: z.string('falta a chave de teste do Stripe').startsWith('sk_test_', 'só chaves de teste (sk_test_) são aceitas'),
    STRIPE_WEBHOOK_SECRET: z.string('falta o segredo mostrado por stripe listen').startsWith('whsec_', 'deve começar com whsec_'),
  })
  .refine((s) => s.LLM_PROVIDER === 'plan' || s.ANTHROPIC_API_KEY, { path: ['ANTHROPIC_API_KEY'], error: 'obrigatória com LLM_PROVIDER=api' });

export type Settings = z.infer<typeof schema>;

export function readSettings(env: NodeJS.ProcessEnv): Settings {
  const result = schema.safeParse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  if (!result.success) throw new Error(`Confira o arquivo .env:\n${result.error.issues.map((i) => `- ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  return result.data;
}

export function connectLlm({ LLM_PROVIDER, LLM_MODEL, ANTHROPIC_API_KEY }: Settings): Llm {
  const model = MODELS[LLM_MODEL];
  return twice(LLM_PROVIDER === 'api' ? anthropicApi(model, new Anthropic({ apiKey: ANTHROPIC_API_KEY })) : claudeCode(model));
}
