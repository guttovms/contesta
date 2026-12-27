import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

export type Message = { role: 'system' | 'user'; content: string };
export type Llm = <T>(schema: z.ZodType<T>, messages: Message[]) => Promise<T>;

export class InvalidOutputError extends Error {}
export class ProviderError extends Error {}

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

export type Runner = (args: string[], input: string) => Promise<string>;

const BEFORE_THE_PLAN = /^(ANTHROPIC_|CLAUDE_CODE_USE_)/;

export const planEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !BEFORE_THE_PLAN.test(name))) as NodeJS.ProcessEnv;

const runClaude: Runner = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: tmpdir(), env: planEnv(process.env), stdio: ['pipe', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (error: NodeJS.ErrnoException) =>
      reject(error.code === 'ENOENT' ? new ProviderError('Claude Code não encontrado: instale e faça login, ou use LLM_PROVIDER=api') : error),
    );
    child.stdin.on('error', () => {});
    child.on('close', (code, signal) =>
      out.trim() ? resolve(out) : reject(new Error(`claude exited ${signal ?? code}: ${err.trim().slice(0, 300)}`)),
    );
    child.stdin.end(input);
  });

const text = (messages: Message[], role: Message['role']) => messages.filter((m) => m.role === role).map((m) => m.content).join('\n\n');

type ClaudeOutput = { is_error?: boolean; subtype?: string; api_error_status?: number | null; result?: string; structured_output?: unknown };

const isPassing = ({ subtype, api_error_status: status, result }: ClaudeOutput) =>
  subtype === 'error_during_execution' || (status ? status >= 500 : !!result?.startsWith('API Error:'));

export function claudeCode(model: string, run: Runner = runClaude): Llm {
  return async (schema, messages) => {
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
    const dir = await mkdtemp(join(tmpdir(), 'contesta-'));
    const systemFile = join(dir, 'system.txt');
    await writeFile(systemFile, text(messages, 'system'), { mode: 0o600 });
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
    const output = await run(args, text(messages, 'user')).finally(() => rm(dir, { recursive: true, force: true }));
    const body = json(output) as ClaudeOutput | undefined;
    if (!body) throw new Error(`Claude Code: resposta ilegível: ${output.slice(0, 300)}`);
    if (body.subtype === 'error_max_structured_output_retries') throw new InvalidOutputError('Claude Code: resposta fora do formato');
    if (body.is_error) throw new (isPassing(body) ? Error : ProviderError)(`Claude Code: ${body.result ?? body.subtype}`);
    return parse(schema, body.structured_output);
  };
}

export function anthropicApi(model: string, client: Anthropic): Llm {
  return async (schema, messages) => {
    const response = await client.messages
      .create({
        model,
        max_tokens: 16_000,
        system: text(messages, 'system'),
        messages: [{ role: 'user', content: text(messages, 'user') }],
        output_config: { format: { type: 'json_schema', schema: zodOutputFormat(schema).schema } },
      })
      .catch((error: unknown) => {
        throw error instanceof Anthropic.APIError ? new ProviderError(`API da Anthropic: ${error.message}`) : error;
      });
    if (response.stop_reason !== 'end_turn') throw new InvalidOutputError(`resposta interrompida: ${response.stop_reason}`);
    const block = response.content.findLast((b) => b.type === 'text');
    return parse(schema, json(block?.text ?? ''));
  };
}

export function twice(llm: Llm): Llm {
  return (schema, messages) =>
    llm(schema, messages).catch((error: unknown) => {
      if (error instanceof ProviderError) throw error;
      return llm(schema, messages);
    });
}
