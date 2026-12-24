import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

export type Message = { role: 'system' | 'user'; content: string };
export type Llm = <T>(schema: z.ZodType<T>, messages: Message[]) => Promise<T>;

export class InvalidOutputError extends Error {}

const TIMEOUT_MS = 300_000;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new InvalidOutputError(`resposta fora do formato: ${z.prettifyError(result.error)}`);
  return result.data;
}

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

export function ollama(model: string, host = 'http://127.0.0.1:11434'): Llm {
  return async (schema, messages) => {
    const res = await fetch(`${host}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        format: z.toJSONSchema(schema),
        stream: false,
        think: false,
        options: { temperature: 0, num_ctx: 8192 },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
    const { message } = (await res.json()) as { message: { content: string } };
    return parse(schema, json(message.content));
  };
}

export type Runner = (args: string[], input: string) => Promise<string>;

const runClaude: Runner = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.stdin.on('error', () => {});
    child.on('close', (code, signal) =>
      code === 0 && out.trim() ? resolve(out) : reject(new Error(`claude exited ${signal ?? code}: ${(err.trim() || out.trim()).slice(0, 300)}`)),
    );
    child.stdin.end(input);
  });

export function claudeCode(model: string, run: Runner = runClaude): Llm {
  return async (schema, messages) => {
    const text = (role: Message['role']) => messages.filter((m) => m.role === role).map((m) => m.content).join('\n\n');
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
    const dir = await mkdtemp(join(tmpdir(), 'contesta-'));
    const systemFile = join(dir, 'system.txt');
    await writeFile(systemFile, text('system'), { mode: 0o600 });
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', model,
      '--tools', '',
      '--strict-mcp-config',
      '--mcp-config', '{"mcpServers":{}}',
      '--disable-slash-commands',
      '--setting-sources', '',
      '--no-session-persistence',
      '--system-prompt-file', systemFile,
      '--json-schema', JSON.stringify(jsonSchema),
    ];
    const output = await run(args, text('user')).finally(() => rm(dir, { recursive: true, force: true }));
    const body = json(output) as { is_error?: boolean; result?: string; structured_output?: unknown } | undefined;
    if (!body || body.is_error) throw new Error(`Claude Code: ${body?.result ?? 'sem resposta'}`);
    return parse(schema, body.structured_output);
  };
}

export function twice(llm: Llm): Llm {
  return (schema, messages) => llm(schema, messages).catch(() => llm(schema, messages));
}
