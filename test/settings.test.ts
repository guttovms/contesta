import { describe, expect, it } from 'vitest';
import { readSettings } from '../src/settings.ts';

const env = (over: Record<string, string> = {}) =>
  ({ STRIPE_SECRET_KEY: 'sk_test_1', STRIPE_WEBHOOK_SECRET: 'whsec_1', ...over }) as unknown as NodeJS.ProcessEnv;

describe('readSettings', () => {
  it('uses the plan and Sonnet unless told otherwise, even when a key exists', () => {
    expect(readSettings(env({ ANTHROPIC_API_KEY: 'k', LLM_MODEL: '' }))).toMatchObject({ LLM_PROVIDER: 'plan', LLM_MODEL: 'sonnet' });
    expect(readSettings(env({ LLM_PROVIDER: 'api', ANTHROPIC_API_KEY: 'k', LLM_MODEL: 'haiku' }))).toMatchObject({ LLM_PROVIDER: 'api', LLM_MODEL: 'haiku' });
  });

  it.each([
    [{ LLM_PROVIDER: 'chatgpt' }, 'LLM_PROVIDER: use plan ou api'],
    [{ LLM_PROVIDER: 'api', ANTHROPIC_API_KEY: '' }, 'ANTHROPIC_API_KEY: obrigatória com LLM_PROVIDER=api'],
    [{ STRIPE_SECRET_KEY: '' }, 'STRIPE_SECRET_KEY: falta a chave de teste do Stripe'],
    [{ STRIPE_SECRET_KEY: 'sk_live_secret' }, 'STRIPE_SECRET_KEY: só chaves de teste (sk_test_) são aceitas'],
  ])('refuses %j without showing the values', (over, problem) => {
    expect(() => readSettings(env(over))).toThrow(problem);
    expect(() => readSettings(env(over))).not.toThrow('sk_live_secret');
  });
});
