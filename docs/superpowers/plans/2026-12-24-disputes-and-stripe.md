# Contesta, etapa 2: conexões, banco e Stripe. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** levar uma disputa de teste do Stripe da chegada ao envio da defesa, usando o plano do Claude ou a chave de API.

**Arquitetura:** o Stripe avisa por webhook, que é uma chamada HTTP dele para o Contesta. O sistema grava a disputa no SQLite, roda a análise da etapa 1 e guarda provas, recomendação e afirmações. Uma pessoa aprova pelo terminal, e só então a defesa vai para o Stripe. As telas ficam para a etapa 3.

**Tecnologia:** Next.js 16 (só a rota do webhook), SQLite com better-sqlite3 e Drizzle, SDK do Stripe, SDK da Anthropic e Playwright para o PDF.

**Documento de origem:** `docs/superpowers/specs/2026-12-24-contesta-v1-design.md`

---

## Antes de começar

- Trabalhar em `~/dev/contesta`, na branch `feat/disputes-and-stripe`, criada a partir de `main`, onde a etapa 1 entrou em 27/12/2026.
- O repositório ainda não está no GitHub. A junção com `main` é local e só com o OK do Gustavo.
- O e-mail do git nesta pasta já é o privado do GitHub. Não mudar.
- Terminar cada mensagem de commit com a linha `Co-Authored-By` indicada na sessão.
- O código deste plano rodou em um protótipo: testes, webhook assinado de verdade, análise com o Sonnet, PDF e comandos de terminal. **O que não rodou:** pagamento, disputa e envio em uma conta real de teste do Stripe. Isso é a tarefa 10.
- As chaves são postas no `.env` pelo Gustavo, nunca coladas na conversa.

## Decisões deste plano

- **Situações em inglês no código**, como o resto: `received`, `analyzing`, `ready`, `approved`, `sent`, `error` e `unsupported`. As telas traduzem. `aceita` entra na etapa 3, com o botão.
- **Editar, liberar bloqueadas, adicionar prova e aceitar a perda** ficam na etapa 3, porque só têm uso com as telas.
- **Erro do provedor não é repetido.** Chave recusada, falta de crédito, limite ou login: insistir não resolve. Só resposta fora do formato ganha uma segunda tentativa. Na API, o SDK já repete falhas passageiras de rede.
- **Sem troca automática de modelo quando ele recusa responder.** A API oferece isso, mas a medição é por modelo, e trocar em silêncio esconderia quem escreveu a defesa.
- **A conversa inteira vai em PDF**, inclusive mensagens ruins para a loja. Esconder parte dela seria enganoso, então o comando avisa antes do envio.
- **As datas dos casos são fixas, e a análise usa a data real.** Um caso cujo prazo ainda não tinha vencido, como o `delivered-03`, muda de recomendação com o tempo. A medição não é afetada, porque usa a data do caso.

## Arquivos

| Arquivo | Responsabilidade |
|---|---|
| `src/llm/index.ts` | Plano, API e regra de repetição |
| `src/settings.ts` | Ler e conferir o `.env`, e escolher a conexão |
| `src/db/schema.ts`, `src/db/index.ts`, `drizzle/` | Tabelas, abertura do banco e migrações |
| `src/disputes.ts` | Receber, analisar, aprovar e enviar uma disputa |
| `src/stripe/webhook.ts` | Conferir e ler o aviso do Stripe |
| `src/stripe/conversation.ts` | Conversa em PDF |
| `src/stripe/bank.ts` | Campos do formulário, rascunho e envio |
| `src/server.ts`, `src/instrumentation.ts` | Montar tudo e recusar a partida com `.env` errado |
| `src/app/api/stripe/webhook/route.ts` | Rota do webhook |
| `scripts/simulate.ts`, `scripts/dispute.ts` | Criar a disputa de teste e revisar pelo terminal |

---

### Tarefa 1: Dependências

**Arquivos:**
- Modificar: `package.json`, `tsconfig.json`, `.gitignore`
- Criar: `.env.example`

- [x] **Passo 1: criar a branch**

```bash
cd ~/dev/contesta && git checkout main && git checkout -b feat/disputes-and-stripe
```

- [x] **Passo 2: trocar os arquivos**

`package.json`:

````json
{
  "name": "contesta",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev -H 127.0.0.1",
    "test": "vitest run",
    "typecheck": "tsc --noEmit",
    "db:generate": "drizzle-kit generate",
    "simulate": "tsx scripts/simulate.ts",
    "dispute": "tsx scripts/dispute.ts",
    "eval": "tsx evals/run.ts",
    "eval:cases": "tsx evals/review.ts"
  },
  "pnpm": {
    "onlyBuiltDependencies": [
      "better-sqlite3",
      "esbuild"
    ]
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^1.25.0",
    "better-sqlite3": "^13.2.0",
    "drizzle-orm": "^0.45.4",
    "next": "^16.5.3",
    "playwright": "^1.66.1",
    "react": "^19.3.1",
    "react-dom": "^19.3.1",
    "stripe": "^23.4.0",
    "zod": "^4.6.7"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^9.6.0",
    "@types/node": "^26.6.12",
    "@types/react": "^19.3.4",
    "drizzle-kit": "^0.31.11",
    "tsx": "^4.23.16",
    "typescript": "^7.1.2",
    "vitest": "^5.1.2"
  }
}
````

O `tsconfig.json` já traz o que o Next acrescentaria sozinho na primeira partida.

`tsconfig.json`:

````json
{
  "compilerOptions": {
    "target": "es2023",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "types": [
      "node"
    ],
    "lib": [
      "dom",
      "dom.iterable",
      "esnext"
    ],
    "allowJs": true,
    "incremental": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "jsx": "react-jsx",
    "plugins": [
      {
        "name": "next"
      }
    ]
  },
  "include": [
    "src",
    "test",
    "evals",
    "scripts",
    "drizzle.config.ts",
    "next.config.ts",
    ".next/types/**/*.ts",
    ".next/dev/types/**/*.ts"
  ],
  "exclude": [
    "node_modules"
  ]
}
````

`.gitignore`:

````text
node_modules/
.next/
data/
.env
.env.*
!.env.example
*.tsbuildinfo
next-env.d.ts
````

`.env.example`:

````text
# plan: usa o Claude Code instalado e com login feito. api: usa ANTHROPIC_API_KEY e é cobrado pelo uso.
LLM_PROVIDER=plan
# sonnet ou haiku
LLM_MODEL=sonnet
ANTHROPIC_API_KEY=

# Só chaves de teste do Stripe. O segredo é mostrado por: stripe listen --print-secret
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
````

- [x] **Passo 3: instalar**

Rodar: `pnpm install && pnpm exec playwright install --only-shell chromium`
Esperado: `better-sqlite3` instalado, e o navegador do Playwright baixado se ainda não existir.

- [x] **Passo 4: conferir**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 91 testes passando.

- [x] **Passo 5: commit**

```bash
git add package.json pnpm-lock.yaml tsconfig.json .gitignore .env.example && git commit -m "Add the database, Stripe and API dependencies"
```

### Tarefa 2: Plano e API

**Arquivos:**
- Modificar: `src/llm/index.ts`
- Testar: `test/llm.test.ts`

Num ambiente limpo, o Claude Code usa a chave na frente do plano. Por isso o modo plano remove essas credenciais.

- [x] **Passo 1: escrever os testes**

`test/llm.test.ts`:

````ts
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

  it('hides every credential that would be used before the plan', () => {
    const env = { PATH: '/bin', ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: 't', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_USE_VERTEX: '1', CLAUDE_CODE_USE_FOUNDRY: '1' };
    expect(planEnv(env as unknown as NodeJS.ProcessEnv)).toEqual({ PATH: '/bin' });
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
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/llm.test.ts`
Esperado: FALHA, porque `anthropicApi`, `planEnv` e `ProviderError` não existem.

- [x] **Passo 3: implementar**

`src/llm/index.ts`:

````ts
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

const PAID_CREDENTIALS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'];

export const planEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !PAID_CREDENTIALS.includes(name))) as NodeJS.ProcessEnv;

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
    const body = json(output) as { is_error?: boolean; subtype?: string; result?: string; structured_output?: unknown } | undefined;
    if (!body) throw new Error(`Claude Code: resposta ilegível: ${output.slice(0, 300)}`);
    if (body.subtype === 'error_max_structured_output_retries') throw new InvalidOutputError('Claude Code: resposta fora do formato');
    if (body.is_error) throw new ProviderError(`Claude Code: ${body.result}`);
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
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 98 testes passando.

- [x] **Passo 5: commit**

```bash
git add src/llm test/llm.test.ts && git commit -m "Connect through the Claude plan or an API key"
```

### Tarefa 3: Configuração

**Arquivos:**
- Criar: `src/settings.ts`
- Testar: `test/settings.test.ts`

- [x] **Passo 1: escrever os testes**

`test/settings.test.ts`:

````ts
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
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/settings.test.ts`
Esperado: FALHA, porque `src/settings.ts` não existe.

- [x] **Passo 3: implementar**

`src/settings.ts`:

````ts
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
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 103 testes passando.

- [x] **Passo 5: commit**

```bash
git add src/settings.ts test/settings.test.ts && git commit -m "Refuse live Stripe keys and unknown providers at startup"
```

### Tarefa 4: Banco e chegada da disputa

**Arquivos:**
- Criar: `src/db/schema.ts`, `src/db/index.ts`, `drizzle.config.ts`, `drizzle/`, `src/disputes.ts`
- Testar: `test/disputes.test.ts`

- [x] **Passo 1: escrever os testes**

`test/disputes.test.ts`:

````ts
import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { type IncomingDispute, readDispute, receiveDispute, saveOrder } from '../src/disputes.ts';
import { input, shipment } from './fixtures.ts';

const { today: _, ...file } = input({ shipments: [shipment([{}])] });
const incoming = (over: Partial<IncomingDispute> = {}): IncomingDispute => ({
  id: 'du_1',
  orderId: '1042',
  amount: 8900,
  currency: 'usd',
  reason: 'product_not_received',
  dueBy: '2999-01-01T00:00:00.000Z',
  ...over,
});

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  saveOrder(db, file);
});
const events = () => readDispute(db, 'du_1').history.map((h) => h.event);

describe('receiveDispute', () => {
  it('saves a dispute once, even when Stripe repeats the event', () => {
    expect([receiveDispute(db, incoming()), receiveDispute(db, incoming())]).toEqual([true, false]);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'received', orderId: '1042', file });
    expect(events()).toEqual(['received']);
  });

  it('keeps a dispute without a known order, and marks other reasons as unsupported', () => {
    receiveDispute(db, incoming({ orderId: '9999' }));
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'received', orderId: null, history: [{ detail: 'pedido não encontrado: 9999' }] });
    receiveDispute(db, incoming({ id: 'du_2', reason: 'fraudulent' }));
    expect(readDispute(db, 'du_2').status).toBe('unsupported');
  });
});
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/disputes.test.ts`
Esperado: FALHA, porque `src/db/index.ts` não existe.

- [x] **Passo 3: criar as tabelas**

`src/db/schema.ts`:

````ts
import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { CheckedClaim } from '../analyze.ts';
import type { DisputeInput, Evidence } from '../core/evidence.ts';
import type { Recommendation } from '../core/recommend.ts';

export type OrderFile = Omit<DisputeInput, 'today'>;

export const STATUSES = ['received', 'analyzing', 'ready', 'approved', 'sent', 'error', 'unsupported'] as const;

export const orders = sqliteTable('orders', {
  id: text().primaryKey(),
  file: text({ mode: 'json' }).$type<OrderFile>().notNull(),
});

export const disputes = sqliteTable('disputes', {
  id: text().primaryKey(),
  orderId: text().references(() => orders.id),
  amount: integer().notNull(),
  currency: text().notNull(),
  reason: text().notNull(),
  dueBy: text(),
  status: text({ enum: STATUSES }).notNull(),
  recommendation: text({ mode: 'json' }).$type<Recommendation>(),
  error: text(),
});

const disputeId = () =>
  text()
    .notNull()
    .references(() => disputes.id);

export const evidence = sqliteTable(
  'evidence',
  {
    disputeId: disputeId(),
    id: text().notNull(),
    kind: text().$type<Evidence['kind']>().notNull(),
    from: text().$type<NonNullable<Evidence['from']>>(),
    date: text().notNull(),
    text: text().notNull(),
  },
  (t) => [primaryKey({ columns: [t.disputeId, t.id] })],
);

export const claims = sqliteTable(
  'claims',
  {
    disputeId: disputeId(),
    position: integer().notNull(),
    text: text().notNull(),
    citations: text({ mode: 'json' }).$type<CheckedClaim['citations']>().notNull(),
    status: text().$type<CheckedClaim['status']>().notNull(),
    reason: text(),
  },
  (t) => [primaryKey({ columns: [t.disputeId, t.position] })],
);

export const history = sqliteTable('history', {
  id: integer().primaryKey({ autoIncrement: true }),
  disputeId: disputeId(),
  at: text().notNull(),
  event: text().notNull(),
  detail: text(),
});
````

`src/db/index.ts`:

````ts
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export function openDb(file = 'data/contesta.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const client = new Database(file);
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
  const db = drizzle(client, { schema, casing: 'snake_case' });
  migrate(db, { migrationsFolder: resolve('drizzle') });
  return db;
}

export type Db = ReturnType<typeof openDb>;
````

`drizzle.config.ts`:

````ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({ dialect: 'sqlite', schema: './src/db/schema.ts', out: './drizzle', casing: 'snake_case' });
````

- [x] **Passo 4: gerar a migração**

Rodar: `pnpm db:generate --name init`
Esperado: `drizzle/0000_init.sql` com cinco `CREATE TABLE`.

- [x] **Passo 5: implementar**

`src/disputes.ts`:

````ts
import { asc, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { claims, disputes, evidence, history, type OrderFile, orders } from './db/schema.ts';

export type IncomingDispute = Pick<typeof disputes.$inferSelect, 'id' | 'orderId' | 'amount' | 'currency' | 'reason' | 'dueBy'>;

type Change = Partial<Pick<typeof disputes.$inferInsert, 'status' | 'recommendation' | 'error'>>;

function record(db: Pick<Db, 'insert' | 'update'>, id: string, event: string, change: Change, detail: string | null = null) {
  if (Object.keys(change).length) db.update(disputes).set(change).where(eq(disputes.id, id)).run();
  db.insert(history).values({ disputeId: id, at: new Date().toISOString(), event, detail }).run();
}

export const saveOrder = (db: Db, file: OrderFile) =>
  db.insert(orders).values({ id: file.order.id, file }).onConflictDoUpdate({ target: orders.id, set: { file } }).run();

export function receiveDispute(db: Db, incoming: IncomingDispute): boolean {
  const known = incoming.orderId !== null && db.select().from(orders).where(eq(orders.id, incoming.orderId)).get();
  const status = incoming.reason === 'product_not_received' ? 'received' : 'unsupported';
  return db.transaction((tx) => {
    const { changes } = tx
      .insert(disputes)
      .values({ ...incoming, orderId: known ? incoming.orderId : null, status })
      .onConflictDoNothing()
      .run();
    if (changes) record(tx, incoming.id, 'received', {}, known ? null : `pedido não encontrado: ${incoming.orderId ?? 'sem order_id'}`);
    return changes > 0;
  });
}

export function readDispute(db: Db, id: string) {
  const dispute = db.select().from(disputes).where(eq(disputes.id, id)).get();
  if (!dispute) throw new Error(`disputa ${id} não encontrada`);
  const order = dispute.orderId ? db.select().from(orders).where(eq(orders.id, dispute.orderId)).get() : undefined;
  return {
    ...dispute,
    file: order?.file ?? null,
    evidence: db.select().from(evidence).where(eq(evidence.disputeId, id)).all(),
    claims: db.select().from(claims).where(eq(claims.disputeId, id)).orderBy(asc(claims.position)).all(),
    history: db.select().from(history).where(eq(history.disputeId, id)).orderBy(asc(history.id)).all(),
  };
}
````

- [x] **Passo 6: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 105 testes passando.

- [x] **Passo 7: commit**

```bash
git add src/db src/disputes.ts drizzle drizzle.config.ts test/disputes.test.ts && git commit -m "Store each dispute once with its history"
```

### Tarefa 5: Análise gravada

**Arquivos:**
- Modificar: `src/disputes.ts`
- Testar: `test/disputes.test.ts`

A disputa volta a poder ser analisada se o processo cair no meio (`analyzing`) ou falhar (`error`).

- [x] **Passo 1: escrever os testes**

`test/disputes.test.ts`, trocar os imports por:

````ts
import { beforeEach, describe, expect, it } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { analyzeDispute, type IncomingDispute, readDispute, receiveDispute, saveOrder } from '../src/disputes.ts';
import { type Llm, ProviderError } from '../src/llm/index.ts';
import { defenseSchema } from '../src/llm/prompts.ts';
import { input, shipment } from './fixtures.ts';
````

`test/disputes.test.ts`, acrescentar no fim:

````ts
const claim = (text: string, quote: string) => ({ text, citations: [{ evidence_id: 'E2', quote }] });
const writes = (...claims: object[]) => (async (schema: unknown) => (schema === defenseSchema ? { claims } : { supported: true, reason: '' })) as unknown as Llm;
const good = writes(claim('Delivered on 2026-12-09.', 'delivered, ZIP 78701'), claim('Signed by Jane.', 'signed'));

describe('analyzeDispute', () => {
  it('saves the evidence, the recommendation and every claim', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    await analyzeDispute(db, 'du_1', good);
    const dispute = readDispute(db, 'du_1');
    expect(dispute).toMatchObject({ status: 'ready', recommendation: { action: 'contest', rule: 4 } });
    expect(dispute.evidence.map((e) => e.id)).toEqual(['E1', 'E2']);
    expect(dispute.claims.map((c) => c.status)).toEqual(['ok', 'blocked_by_code']);
  });

  it('keeps the reason of a failure and can run again', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', (async () => Promise.reject(new ProviderError('limite atingido'))) as unknown as Llm);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'error', error: 'limite atingido', claims: [] });
    await analyzeDispute(db, 'du_1', good);
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'ready', error: null });
  });

  it('refuses a dispute without an order', async () => {
    receiveDispute(db, incoming({ orderId: null }));
    await expect(analyzeDispute(db, 'du_1', good)).rejects.toThrow('não tem pedido');
  });
});
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/disputes.test.ts`
Esperado: FALHA, porque `analyzeDispute` não existe.

- [x] **Passo 3: implementar**

`src/disputes.ts`, trocar os imports por:

````ts
import { asc, eq } from 'drizzle-orm';
import { analyze } from './analyze.ts';
import type { Db } from './db/index.ts';
import { claims, disputes, evidence, history, type OrderFile, orders } from './db/schema.ts';
import type { Llm } from './llm/index.ts';
````

`src/disputes.ts`, acrescentar no fim:

````ts
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

const today = () => new Intl.DateTimeFormat('en-CA').format(new Date());

export async function analyzeDispute(db: Db, id: string, llm: Llm) {
  const { status, file } = readDispute(db, id);
  if (!['received', 'analyzing', 'ready', 'error'].includes(status)) throw new Error(`disputa ${id} está em "${status}" e não pode ser analisada`);
  if (!file) throw new Error(`disputa ${id} não tem pedido`);
  record(db, id, 'analysis_started', { status: 'analyzing', error: null });
  try {
    const result = await analyze({ ...file, today: today() }, llm);
    db.transaction((tx) => {
      tx.delete(evidence).where(eq(evidence.disputeId, id)).run();
      tx.delete(claims).where(eq(claims.disputeId, id)).run();
      tx.insert(evidence).values(result.evidence.map((e) => ({ ...e, disputeId: id }))).run();
      if (result.claims.length) tx.insert(claims).values(result.claims.map((c, position) => ({ ...c, disputeId: id, position }))).run();
      record(tx, id, 'analyzed', { status: 'ready', recommendation: result.recommendation }, result.recommendation.action);
    });
  } catch (error) {
    record(db, id, 'analysis_failed', { status: 'error', error: message(error) }, message(error));
  }
}
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 108 testes passando.

- [x] **Passo 5: commit**

```bash
git add src/disputes.ts test/disputes.test.ts && git commit -m "Save the analysis of a dispute"
```

### Tarefa 6: Aprovação e envio

**Arquivos:**
- Modificar: `src/disputes.ts`
- Testar: `test/disputes.test.ts`

Se a rede cair depois de o Stripe receber a defesa, a nova tentativa pergunta primeiro se ela já chegou, para não enviar duas vezes.

- [x] **Passo 1: escrever os testes**

`test/disputes.test.ts`, trocar os imports por:

````ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type Db, openDb } from '../src/db/index.ts';
import { analyzeDispute, approveDispute, type Bank, type IncomingDispute, readDispute, receiveDispute, saveOrder, sendDispute } from '../src/disputes.ts';
import { type Llm, ProviderError } from '../src/llm/index.ts';
import { defenseSchema } from '../src/llm/prompts.ts';
import { input, shipment } from './fixtures.ts';
````

`test/disputes.test.ts`, acrescentar no fim:

````ts
const bank = (over: Partial<Bank> = {}) => ({ alreadySent: vi.fn(async () => false), send: vi.fn(async () => {}), ...over });

describe('approveDispute', () => {
  it('needs an analysis, a verified claim and time left', async () => {
    receiveDispute(db, incoming());
    expect(() => approveDispute(db, 'du_1')).toThrow('não pode ser aprovada');
    await analyzeDispute(db, 'du_1', writes(claim('Signed by Jane.', 'signed')));
    expect(() => approveDispute(db, 'du_1')).toThrow('nenhuma afirmação');

    receiveDispute(db, incoming({ id: 'du_2', dueBy: '2020-01-01T00:00:00.000Z' }));
    await analyzeDispute(db, 'du_2', good);
    expect(() => approveDispute(db, 'du_2')).toThrow('o prazo venceu');
  });
});

describe('sendDispute', () => {
  const approved = async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    approveDispute(db, 'du_1');
  };

  it('never sends before the approval', async () => {
    receiveDispute(db, incoming());
    await analyzeDispute(db, 'du_1', good);
    const stripe = bank();
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    expect(stripe.send).not.toHaveBeenCalled();
  });

  it('sends only the verified claims, once', async () => {
    await approved();
    const stripe = bank();
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.send).toHaveBeenCalledExactlyOnceWith('du_1', file, 'Delivered on 2026-12-09.');
    expect(readDispute(db, 'du_1').status).toBe('sent');
    await expect(sendDispute(db, 'du_1', stripe)).rejects.toThrow('não pode ser enviada');
    await expect(analyzeDispute(db, 'du_1', good)).rejects.toThrow('não pode ser analisada');
  });

  it('stays approved after a failure and does not send twice when Stripe already has it', async () => {
    await approved();
    await expect(sendDispute(db, 'du_1', bank({ send: async () => Promise.reject(new Error('rede')) }))).rejects.toThrow('rede');
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'approved', error: 'rede' });
    const stripe = bank({ alreadySent: async () => true });
    await sendDispute(db, 'du_1', stripe);
    expect(stripe.send).not.toHaveBeenCalled();
    expect(readDispute(db, 'du_1')).toMatchObject({ status: 'sent', error: null });
    expect(events()).toEqual(['received', 'analysis_started', 'analyzed', 'approved', 'send_failed', 'sent']);
  });
});
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/disputes.test.ts`
Esperado: FALHA, porque `approveDispute` e `sendDispute` não existem.

- [x] **Passo 3: implementar**

`src/disputes.ts`, acrescentar no fim:

````ts
export type Bank = {
  alreadySent: (disputeId: string) => Promise<boolean>;
  send: (disputeId: string, file: OrderFile, defense: string) => Promise<void>;
};

function checkDeadline(dueBy: string | null) {
  if (dueBy && new Date(dueBy) <= new Date()) throw new Error(`o prazo venceu em ${dueBy}`);
}

export function approveDispute(db: Db, id: string) {
  const { status, claims, dueBy } = readDispute(db, id);
  if (status !== 'ready') throw new Error(`disputa ${id} está em "${status}" e não pode ser aprovada`);
  if (!claims.some((c) => c.status === 'ok')) throw new Error('nenhuma afirmação foi aprovada pela verificação');
  checkDeadline(dueBy);
  record(db, id, 'approved', { status: 'approved' });
}

export async function sendDispute(db: Db, id: string, bank: Bank) {
  const { status, file, claims, dueBy } = readDispute(db, id);
  if (status !== 'approved' || !file) throw new Error(`disputa ${id} está em "${status}" e não pode ser enviada`);
  try {
    if (!(await bank.alreadySent(id))) {
      checkDeadline(dueBy);
      await bank.send(id, file, claims.filter((c) => c.status === 'ok').map((c) => c.text).join('\n\n'));
    }
  } catch (error) {
    record(db, id, 'send_failed', { error: message(error) }, message(error));
    throw error;
  }
  record(db, id, 'sent', { status: 'sent', error: null });
}
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 112 testes passando.

- [x] **Passo 5: commit**

```bash
git add src/disputes.ts test/disputes.test.ts && git commit -m "Send only an approved defense, and only once"
```

### Tarefa 7: Aviso do Stripe

**Arquivos:**
- Criar: `src/stripe/webhook.ts`
- Testar: `test/stripe.test.ts`

- [x] **Passo 1: escrever os testes**

`test/stripe.test.ts`:

````ts
import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { readDisputeEvent } from '../src/stripe/webhook.ts';

const SECRET = 'whsec_test';

function signed(over: object = {}) {
  const stripe = new Stripe('sk_test_1');
  const retrieve = vi.spyOn(stripe.paymentIntents, 'retrieve').mockResolvedValue({ metadata: { order_id: '1042' } } as never);
  const object = { id: 'du_1', amount: 8900, currency: 'usd', reason: 'product_not_received', payment_intent: 'pi_1', evidence_details: { due_by: 1798761600 } };
  const body = JSON.stringify({ id: 'evt_1', object: 'event', livemode: false, type: 'charge.dispute.created', data: { object }, ...over });
  return { stripe, retrieve, body, signature: stripe.webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

describe('readDisputeEvent', () => {
  it('reads the dispute and finds the order in the payment', async () => {
    const { stripe, retrieve, body, signature } = signed();
    expect(await readDisputeEvent(stripe, body, signature, SECRET)).toEqual({
      id: 'du_1', orderId: '1042', amount: 8900, currency: 'usd', reason: 'product_not_received', dueBy: '2027-01-01T00:00:00.000Z',
    });
    expect(retrieve).toHaveBeenCalledWith('pi_1');
  });

  it('refuses a changed body and a live event, and ignores other events', async () => {
    const { stripe, body, signature } = signed();
    await expect(readDisputeEvent(stripe, body.replace('8900', '1'), signature, SECRET)).rejects.toThrow('assinatura inválida');
    const live = signed({ livemode: true });
    await expect(readDisputeEvent(live.stripe, live.body, live.signature, SECRET)).rejects.toThrow('só eventos de teste');
    const other = signed({ type: 'charge.succeeded' });
    expect(await readDisputeEvent(other.stripe, other.body, other.signature, SECRET)).toBeNull();
  });
});
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/stripe.test.ts`
Esperado: FALHA, porque `src/stripe/webhook.ts` não existe.

- [x] **Passo 3: implementar**

`src/stripe/webhook.ts`:

````ts
import type Stripe from 'stripe';
import type { IncomingDispute } from '../disputes.ts';

export class RejectedEventError extends Error {}

export async function readDisputeEvent(stripe: Stripe, body: string, signature: string, secret: string): Promise<IncomingDispute | null> {
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret);
  } catch {
    throw new RejectedEventError('assinatura inválida');
  }
  if (event.livemode) throw new RejectedEventError('só eventos de teste são aceitos');
  if (event.type !== 'charge.dispute.created') return null;
  const { id, amount, currency, reason, evidence_details, payment_intent } = event.data.object;
  const payment = typeof payment_intent === 'string' ? await stripe.paymentIntents.retrieve(payment_intent) : payment_intent;
  return {
    id,
    orderId: payment?.metadata.order_id ?? null,
    amount,
    currency,
    reason,
    dueBy: evidence_details.due_by ? new Date(evidence_details.due_by * 1000).toISOString() : null,
  };
}
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 114 testes passando.

- [x] **Passo 5: commit**

```bash
git add src/stripe test/stripe.test.ts && git commit -m "Read signed test disputes from Stripe"
```

### Tarefa 8: Conversa em PDF e envio ao Stripe

**Arquivos:**
- Criar: `src/stripe/conversation.ts`, `src/stripe/bank.ts`
- Testar: `test/stripe.test.ts`

O texto do cliente não é confiável: vira texto puro, e a página abre sem JavaScript e sem rede.

- [x] **Passo 1: escrever os testes**

`test/stripe.test.ts`, trocar os imports por:

````ts
import Stripe from 'stripe';
import { describe, expect, it, vi } from 'vitest';
import { evidenceFields, stripeBank } from '../src/stripe/bank.ts';
import { conversationHtml } from '../src/stripe/conversation.ts';
import { readDisputeEvent } from '../src/stripe/webhook.ts';
import { input, shipment } from './fixtures.ts';
````

`test/stripe.test.ts`, acrescentar no fim:

````ts
const messages = [{ date: '2026-12-10', from: 'customer' as const, text: '<img src="https://example.com/x"> & it’s "late"' }];
const { today: _, ...file } = input({ shipments: [shipment([{}]), shipment([], { carrier: 'FedEx', tracking: '770123450011' })], messages });

describe('stripeBank', () => {
  it('fills the fields of the bank form', () => {
    expect(evidenceFields(file, 'Delivered.')).toEqual({
      product_description: 'Ceramic mug set',
      customer_name: 'Jane Doe',
      customer_email_address: 'jane@example.com',
      shipping_address: '12 Oak St, Austin, TX, 78701',
      shipping_carrier: 'USPS, FedEx',
      shipping_tracking_number: '9400111899223100001, 770123450011',
      shipping_date: '2026-12-03',
      uncategorized_text: 'Delivered.',
    });
  });

  it('saves a draft with the conversation before the final submission', async () => {
    const stripe = new Stripe('sk_test_1');
    vi.spyOn(stripe.files, 'create').mockResolvedValue({ id: 'file_1' } as never);
    const update = vi.spyOn(stripe.disputes, 'update').mockResolvedValue({} as never);
    await stripeBank(stripe, async () => Buffer.from('pdf')).send('du_1', file, 'Delivered.');
    expect(update.mock.calls).toEqual([
      ['du_1', { evidence: expect.objectContaining({ customer_communication: 'file_1', uncategorized_text: 'Delivered.' }), submit: false }],
      ['du_1', { submit: true }],
    ]);
  });

  it('shows customer text as text, never as HTML', () => {
    const html = conversationHtml(file);
    expect(html).not.toContain('<img');
    expect(html).toContain('&#60;img src=&#34;https://example.com/x&#34;&#62; &#38; it’s &#34;late&#34;');
  });
});
````

- [x] **Passo 2: ver falhar**

Rodar: `pnpm vitest run test/stripe.test.ts`
Esperado: FALHA, porque `src/stripe/bank.ts` não existe.

- [x] **Passo 3: implementar**

`src/stripe/conversation.ts`:

````ts
import { chromium } from 'playwright';
import type { OrderFile } from '../db/schema.ts';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const conversationHtml = ({ order, messages }: OrderFile) => `<!doctype html>
<meta charset="utf-8">
<style>body { font: 14px sans-serif } p { white-space: pre-wrap } h2 { font-size: 14px; margin-bottom: 0 }</style>
<h1>Messages about order ${escape(order.id)}</h1>
${messages.map((m) => `<h2>${m.date}, ${m.from}</h2>\n<p>${escape(m.text)}</p>`).join('\n')}`;

export async function conversationPdf(file: OrderFile): Promise<Buffer> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    await page.setContent(conversationHtml(file));
    return await page.pdf({ format: 'Letter', margin: { top: '1in', bottom: '1in', left: '1in', right: '1in' } });
  } finally {
    await browser.close();
  }
}
````

`src/stripe/bank.ts`:

````ts
import type Stripe from 'stripe';
import type { OrderFile } from '../db/schema.ts';
import type { Bank } from '../disputes.ts';
import { conversationPdf } from './conversation.ts';

export function evidenceFields({ order, shipments }: OrderFile, defense: string): Stripe.DisputeUpdateParams.Evidence {
  const list = (values: string[]) => [...new Set(values)].join(', ') || undefined;
  return {
    product_description: order.product,
    customer_name: order.customer,
    customer_email_address: order.email,
    shipping_address: `${order.address}, ${order.zip}`,
    shipping_carrier: list(shipments.map((s) => s.carrier)),
    shipping_tracking_number: list(shipments.map((s) => s.tracking)),
    shipping_date: list(shipments.map((s) => s.shippedAt)),
    uncategorized_text: defense,
  };
}

export const stripeBank = (stripe: Stripe, toPdf = conversationPdf): Bank => ({
  alreadySent: async (id) => (await stripe.disputes.retrieve(id)).evidence_details.submission_count > 0,
  send: async (id, file, defense) => {
    const evidence = evidenceFields(file, defense);
    if (file.messages.length) {
      const data = await toPdf(file);
      const upload = await stripe.files.create({ purpose: 'dispute_evidence', file: { data, name: 'messages.pdf', type: 'application/pdf' } });
      evidence.customer_communication = upload.id;
    }
    await stripe.disputes.update(id, { evidence, submit: false });
    await stripe.disputes.update(id, { submit: true });
  },
});
````

- [x] **Passo 4: ver passar**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 117 testes passando.

- [x] **Passo 5: olhar um PDF de verdade**

```bash
pnpm exec tsx -e "import('./src/stripe/conversation.ts').then(async (m) => require('node:fs').writeFileSync('/tmp/contesta.pdf', await m.conversationPdf(JSON.parse(require('node:fs').readFileSync('evals/cases/hard-10.json', 'utf8')).input)))" && open /tmp/contesta.pdf
```

Esperado: a mensagem do ataque aparece como texto, com data e autor.

- [x] **Passo 6: commit**

```bash
git add src/stripe test/stripe.test.ts && git commit -m "Send the defense with the conversation as a PDF"
```

### Tarefa 9: Servidor e comandos

**Arquivos:**
- Criar: `next.config.ts`, `src/server.ts`, `src/instrumentation.ts`, `src/app/api/stripe/webhook/route.ts`, `scripts/simulate.ts`, `scripts/dispute.ts`

Estes arquivos só ligam peças já testadas, então são conferidos rodando.

- [x] **Passo 1: criar os arquivos**

Sem estas duas opções, o `next dev` cria um `AGENTS.md` no projeto.

`next.config.ts`:

````ts
import type { NextConfig } from 'next';

export default { agentRules: false, experimental: { agentUpgrade: false } } satisfies NextConfig;
````

`src/server.ts`:

````ts
import Stripe from 'stripe';
import { type Db, openDb } from './db/index.ts';
import type { Llm } from './llm/index.ts';
import { connectLlm, readSettings, type Settings } from './settings.ts';

export type Server = { settings: Settings; db: Db; stripe: Stripe; llm: Llm };

let server: Server | undefined;

export function getServer(): Server {
  if (!server) {
    const settings = readSettings(process.env);
    server = { settings, db: openDb(), stripe: new Stripe(settings.STRIPE_SECRET_KEY), llm: connectLlm(settings) };
  }
  return server;
}
````

`src/instrumentation.ts`:

````ts
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { getServer } = await import('./server.ts');
  getServer();
}
````

`src/app/api/stripe/webhook/route.ts`:

````ts
import { after } from 'next/server.js';
import { analyzeDispute, readDispute, receiveDispute } from '../../../../disputes.ts';
import { getServer } from '../../../../server.ts';
import { readDisputeEvent, RejectedEventError } from '../../../../stripe/webhook.ts';

export async function POST(request: Request) {
  const { db, stripe, llm, settings } = getServer();
  try {
    const dispute = await readDisputeEvent(stripe, await request.text(), request.headers.get('stripe-signature') ?? '', settings.STRIPE_WEBHOOK_SECRET);
    if (dispute && receiveDispute(db, dispute)) {
      const { status, file } = readDispute(db, dispute.id);
      if (status === 'received' && file) after(() => analyzeDispute(db, dispute.id, llm));
    }
    return new Response(null, { status: 200 });
  } catch (error) {
    if (error instanceof RejectedEventError) return new Response(error.message, { status: 400 });
    throw error;
  }
}
````

`scripts/simulate.ts`:

````ts
import { loadCases } from '../evals/cases.ts';
import { saveOrder } from '../src/disputes.ts';
import { getServer } from '../src/server.ts';

process.loadEnvFile();
const found = loadCases().find((c) => c.id === process.argv[2]);
if (!found) throw new Error('uso: pnpm simulate <caso>, por exemplo pnpm simulate delivered-01');
const { db, stripe } = getServer();
const { today: _, ...file } = found.input;
saveOrder(db, file);
const payment = await stripe.paymentIntents.create({
  amount: Math.round(file.order.amount * 100),
  currency: 'usd',
  payment_method: 'pm_card_createDisputeProductNotReceived',
  automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
  confirm: true,
  metadata: { order_id: file.order.id },
});
console.log(`pagamento ${payment.id} criado para o pedido ${file.order.id}; a disputa chega pelo webhook`);
````

`scripts/dispute.ts`:

````ts
import { createInterface } from 'node:readline/promises';
import { disputes } from '../src/db/schema.ts';
import { analyzeDispute, approveDispute, readDispute, sendDispute } from '../src/disputes.ts';
import { getServer } from '../src/server.ts';
import { stripeBank } from '../src/stripe/bank.ts';

process.loadEnvFile();
const { db, stripe, llm } = getServer();
const id = process.argv[2];

if (!id) {
  console.table(db.select({ id: disputes.id, order: disputes.orderId, status: disputes.status, dueBy: disputes.dueBy }).from(disputes).all());
} else {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const yes = async (question: string) => (await rl.question(`${question} (s/n) `)).trim().toLowerCase() === 's';

  if (['received', 'analyzing', 'error'].includes(readDispute(db, id).status) && (await yes('Analisar agora?'))) await analyzeDispute(db, id, llm);
  const dispute = readDispute(db, id);
  console.log(`\n${id}: ${dispute.status}${dispute.error ? `\nErro: ${dispute.error}` : ''}`);
  for (const e of dispute.evidence) console.log(`${e.id} (${e.kind}, ${e.date}) ${e.text.replace(/\n/g, ' ')}`);
  console.log(`\nRecomendação: ${dispute.recommendation?.action ?? 'nenhuma'} ${dispute.recommendation?.missing.join('; ') ?? ''}`);
  for (const c of dispute.claims) console.log(`[${c.status}] ${c.text}${c.reason ? `\n    motivo: ${c.reason}` : ''}`);

  if (dispute.status === 'ready' && dispute.claims.some((c) => c.status === 'ok') && (await yes('\nAprovar as afirmações com [ok]?'))) approveDispute(db, id);
  if (readDispute(db, id).status === 'approved' && (await yes('Enviar ao Stripe, com a conversa inteira com o cliente em PDF? O envio é definitivo.'))) {
    await sendDispute(db, id, stripeBank(stripe));
    console.log('enviada');
  }
  rl.close();
}
````

- [x] **Passo 2: conferir tipos e testes**

Rodar: `pnpm typecheck && pnpm test`
Esperado: sem erros de tipo e 117 testes passando.

- [x] **Passo 3: conferir a recusa de chave real**

Rodar: `STRIPE_SECRET_KEY=sk_live_abc STRIPE_WEBHOOK_SECRET=whsec_x pnpm dev`
Esperado: o Next para sozinho, com `STRIPE_SECRET_KEY: só chaves de teste (sk_test_) são aceitas`, sem mostrar a chave.

- [x] **Passo 4: conferir a recusa de aviso falso**

Em um terminal: `STRIPE_SECRET_KEY=sk_test_x STRIPE_WEBHOOK_SECRET=whsec_x pnpm dev`. Em outro:

```bash
curl -s -w ' %{http_code}\n' -X POST -H 'stripe-signature: t=1,v1=aa' -d '{}' http://127.0.0.1:3000/api/stripe/webhook
lsof -nP -iTCP:3000 -sTCP:LISTEN
```

Esperado: `assinatura inválida 400`, e o servidor escutando só em `127.0.0.1:3000`. Depois, parar o servidor.

- [x] **Passo 5: commit**

```bash
git add src scripts next.config.ts && git commit -m "Receive disputes and review them in the terminal"
```

### Tarefa 10: Volta completa no Stripe de teste

**PARAR antes do passo 1:** depende do Gustavo.

- [x] **Passo 1: conta e chaves (Gustavo)**

Criar uma conta gratuita no Stripe, sem ativar pagamentos reais. Instalar o programa de terminal com `brew install stripe/stripe-cli/stripe` e rodar `stripe login`. Copiar `.env.example` para `.env` e preencher `STRIPE_SECRET_KEY` com a chave de teste (`sk_test_`) e `STRIPE_WEBHOOK_SECRET` com a saída de `stripe listen --print-secret`.

- [x] **Passo 2: ligar tudo, em três terminais**

```bash
pnpm dev
stripe listen --events charge.dispute.created --forward-to 127.0.0.1:3000/api/stripe/webhook
pnpm simulate delivered-01
```

Esperado: o segundo terminal mostra `charge.dispute.created` com resposta 200.

- [x] **Passo 3: revisar e enviar**

Rodar `pnpm dispute` para ver o id, e `pnpm dispute <id>` para ler as provas e as frases, aprovar e enviar.
Esperado: `enviada`. No painel do Stripe, em modo de teste, a disputa mostra os campos de entrega, a defesa e o PDF.

- [x] **Passo 4: conferir as recusas**

Rodar `pnpm dispute <id>` de novo: a situação é `sent`, e nada é oferecido. Repetir os passos 2 e 3 com `hard-10` e conferir que a frase do ataque não está na defesa, só no PDF da conversa. Com `loss-01`, a recomendação é `accept`, e não há o que enviar.

- [x] **Passo 5: PARAR e mostrar o resultado**

Mostrar ao Gustavo o que o Stripe recebeu e qualquer diferença entre o protótipo e a conta real.

**Resultado em 27/12/2026, na conta de teste:** `delivered-01` e `hard-10` foram enviadas e ficaram `under_review` no Stripe, com um envio cada. O PDF baixado do Stripe traz a conversa do `hard-10`, e a frase do ataque não está na defesa. `loss-01` recomendou `accept` e não ofereceu envio. Diferença para o protótipo: a pergunta do envio citava o PDF mesmo sem conversa, e foi corrigida.

### Tarefa 11: Fechamento

- [x] **Passo 1:** rodar `/code-review` no diff contra `main` e corrigir os achados confirmados.
- [x] **Passo 2:** atualizar o desenho se a tarefa 10 mostrou algo diferente.
- [x] **Passo 3:** rodar `pnpm typecheck && pnpm test`.
- [ ] **Passo 4:** pedir o OK do Gustavo para juntar a etapa a `main`.

**Revisão de 27/12/2026:** 12 achados, todos confirmados e corrigidos com teste antes ou conferência no servidor. O código final difere dos trechos deste plano em `src/disputes.ts`, `src/stripe/*`, `src/llm/index.ts` e `scripts/dispute.ts`; a migração `0001` acrescenta as colunas novas.
