import { existsSync, readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { anthropicApi, claudeCode, InvalidOutputError, type Llm, planEnv, ProviderError, twice } from '../src/llm/index.ts';

const schema = z.object({ ok: z.boolean() });
const messages = [
  { role: 'system' as const, content: 'Rules' },
  { role: 'user' as const, content: 'Data' },
];

describe('claudeCode', () => {
  it('runs without tools or user settings and removes the instructions file', async () => {
    let file = '';
    const llm = claudeCode('claude-haiku-5-5', async (args, input) => {
      const value = (flag: string) => args[args.indexOf(flag) + 1];
      file = value('--system-prompt-file');
      expect(readFileSync(file, 'utf8')).toBe('Rules');
      expect(input).toBe('Data');
      expect([value('--tools'), value('--setting-sources'), value('--model')]).toEqual(['', '', 'claude-haiku-5-5']);
      return JSON.stringify({ structured_output: { ok: true } });
    });
    expect(await llm(schema, messages)).toEqual({ ok: true });
    expect(existsSync(file)).toBe(false);
  });

  it('tells a bad answer from a usage limit', async () => {
    await expect(claudeCode('m', async () => '{"structured_output": {}}')(schema, messages)).rejects.toBeInstanceOf(InvalidOutputError);
    const outOfTries = '{"is_error": true, "subtype": "error_max_structured_output_retries"}';
    await expect(claudeCode('m', async () => outOfTries)(schema, messages)).rejects.toBeInstanceOf(InvalidOutputError);
    await expect(claudeCode('m', async () => '{"is_error": true, "result": "limit"}')(schema, messages)).rejects.toThrow(new ProviderError('Claude Code: limit'));
  });

  it.each([
    ['{"is_error": true, "api_error_status": 529, "result": "Overloaded"}', false],
    ['{"is_error": true, "subtype": "error_during_execution"}', false],
    ['{"is_error": true, "api_error_status": null, "result": "API Error: Connection refused"}', false],
    ['{"is_error": true, "api_error_status": 401, "result": "Invalid API key"}', true],
    ['{"is_error": true, "api_error_status": 429, "result": "API Error: limit"}', true],
    ['{"is_error": true, "api_error_status": null, "result": "Not logged in"}', true],
  ])('tells an account problem from a passing failure: %s', async (output, account) => {
    const error = await claudeCode('m', async () => output)(schema, messages).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof ProviderError).toBe(account);
  });

  it('hides everything that would be used before the plan', () => {
    const paid = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_MANTLE', 'CLAUDE_CODE_USE_ANTHROPIC_AWS'];
    const env = { PATH: '/bin', CLAUDE_CODE_OAUTH_TOKEN: 'plan', ...Object.fromEntries(paid.map((name) => [name, 'x'])) };
    expect(planEnv(env as unknown as NodeJS.ProcessEnv)).toEqual({ PATH: '/bin', CLAUDE_CODE_OAUTH_TOKEN: 'plan' });
  });
});

describe('anthropicApi', () => {
  const reply = (status: number, body: object) => {
    const fetch = vi.fn(async (_url: unknown, _init?: RequestInit) => Response.json(body, { status }));
    return { fetch, llm: anthropicApi('claude-sonnet-5-6', new Anthropic({ apiKey: 'test', fetch: fetch as unknown as typeof globalThis.fetch, maxRetries: 0 })) };
  };
  const answer = (text: string, stop_reason = 'end_turn') => ({ type: 'message', role: 'assistant', content: [{ type: 'text', text }], stop_reason });

  it('sends the rules, the data and the format, and returns the validated answer', async () => {
    const { fetch, llm } = reply(200, answer('{"ok": true}'));
    expect(await llm(schema, messages)).toEqual({ ok: true });
    expect(JSON.parse(fetch.mock.calls[0][1]!.body as string)).toMatchObject({
      model: 'claude-sonnet-5-6',
      system: 'Rules',
      messages: [{ role: 'user', content: 'Data' }],
      output_config: { format: { type: 'json_schema', schema: { type: 'object', required: ['ok'] } } },
    });
  });

  it.each([
    ['a refusal', answer('{"ok": true}', 'refusal')],
    ['an answer cut short', answer('{"ok": tr', 'schema_enforcement_failed')],
    ['an answer outside the format', answer('{}')],
  ])('does not use %s', async (_, body) => {
    await expect(reply(200, body).llm(schema, messages)).rejects.toBeInstanceOf(InvalidOutputError);
  });

  it('reports a rejected key as a provider problem', async () => {
    const { llm } = reply(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    await expect(llm(schema, messages)).rejects.toBeInstanceOf(ProviderError);
  });
});

describe('twice', () => {
  it('retries once and then gives up', async () => {
    const recovers = vi.fn().mockRejectedValueOnce(new Error('hang')).mockResolvedValue({ ok: true });
    expect(await twice(recovers as unknown as Llm)(schema, messages)).toEqual({ ok: true });
    const fails = vi.fn().mockRejectedValue(new Error('hang'));
    await expect(twice(fails as unknown as Llm)(schema, messages)).rejects.toThrow('hang');
    expect(fails).toHaveBeenCalledTimes(2);
  });

  it('does not insist when the provider refuses the account', async () => {
    const refuses = vi.fn().mockRejectedValue(new ProviderError('limit'));
    await expect(twice(refuses as unknown as Llm)(schema, messages)).rejects.toThrow('limit');
    expect(refuses).toHaveBeenCalledTimes(1);
  });
});
