import { existsSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { claudeCode, InvalidOutputError, type Llm, ollama, twice } from '../src/llm/index.ts';

const schema = z.object({ ok: z.boolean() });
const messages = [
  { role: 'system' as const, content: 'Rules' },
  { role: 'user' as const, content: 'Data' },
];

afterEach(() => vi.unstubAllGlobals());

describe('ollama', () => {
  const reply = (content: string) => vi.fn(async () => new Response(JSON.stringify({ message: { content } })));

  it('sends the schema and returns the validated answer', async () => {
    const fetch = reply('{"ok": true}');
    vi.stubGlobal('fetch', fetch);
    expect(await ollama('qwen3:8b')(schema, messages)).toEqual({ ok: true });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ model: 'qwen3:8b', messages, format: { type: 'object' } });
  });

  it('tells a bad answer from a server error', async () => {
    vi.stubGlobal('fetch', reply('not json'));
    await expect(ollama('m')(schema, messages)).rejects.toBeInstanceOf(InvalidOutputError);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no model', { status: 404 })));
    await expect(ollama('m')(schema, messages)).rejects.toThrow('Ollama HTTP 404: no model');
  });
});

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
    await expect(claudeCode('m', async () => '{"is_error": true, "result": "limit"}')(schema, messages)).rejects.toThrow('Claude Code: limit');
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
});
