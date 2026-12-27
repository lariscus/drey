import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import type { ChatMessage } from '../../../shared/llm';
import { installFakeFetch, jsonReply, type FakeFetch } from '../../testing/fake-fetch';
import { DIALECTS, clientOf, type Dialect } from './dialects.testing';

/** One run of the program: what it writes, what it writes to stderr, and how it ends. */
interface Run {
  readonly out?: string;
  readonly err?: string;
  readonly code?: number;
}
const runs = vi.hoisted(() => ({ args: [] as string[][], next: [] as Run[] }));
vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: (_exe: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, exitCode: 0 });
    runs.args.push(args);
    const run = runs.next.shift() ?? {};
    setImmediate(() => {
      child.stdout.write(run.out ?? '');
      child.stderr.write(run.err ?? '');
      setImmediate(() => child.emit('close', run.code ?? 0));
    });
    return child;
  },
}));

import { ClaudeCodeCliProvider } from './claude-code-cli';

const USER: ChatMessage[] = [{ role: 'user', content: 'Hello' }];
const ANTHROPIC = DIALECTS.find((dialect) => dialect.name === 'anthropic')!;
const OPENAI = DIALECTS.find((dialect) => dialect.name === 'openai-compat')!;

let fake: FakeFetch | null = null;
afterEach(() => {
  fake?.restore();
  fake = null;
});

function script(...replies: Response[]): FakeFetch['requests'] {
  fake = installFakeFetch(replies);
  return fake.requests;
}
const refusal = (message: string): Response => jsonReply({ error: { message } }, 400);

/** Where each dialect carries the level, and the words with which a model refuses it. */
const WIRES: readonly { readonly dialect: Dialect; readonly sent: (body: Record<string, unknown> | null | undefined) => unknown; readonly refused: string }[] = [
  { dialect: ANTHROPIC, sent: (body) => body?.['output_config'], refused: 'This model does not support the effort parameter.' },
  { dialect: OPENAI, sent: (body) => body?.['reasoning_effort'], refused: "Unrecognized request argument supplied: reasoning_effort" },
];

describe.each(WIRES)('the effort level over $dialect.name', ({ dialect, sent, refused }) => {
  const level = dialect === ANTHROPIC ? { effort: 'medium' } : 'medium';

  it('rides a call that names one, and no other call', async () => {
    const requests = script(jsonReply(dialect.body('a')), jsonReply(dialect.body('b')));
    const { client } = clientOf(dialect);
    await client.chat(USER, { effort: 'medium' });
    await client.chat(USER);
    expect(requests.map(({ body }) => sent(body))).toEqual([level, undefined]);
  });

  it('goes once more without it when the model refuses it, and later calls start without it', async () => {
    const requests = script(refusal(refused), jsonReply(dialect.body('a')), jsonReply(dialect.body('b')), jsonReply(dialect.body('c')));
    const { client } = clientOf(dialect);
    expect(client.capabilities().effort).toBeDefined();
    await expect(client.chat(USER, { effort: 'medium' })).resolves.toMatchObject({ text: 'a' });
    expect(client.capabilities().effort).toBeUndefined();
    await client.chat(USER, { effort: 'medium' });
    await client.chat(USER, { effort: 'medium', model: 'other-model' });
    expect(requests.map(({ body }) => sent(body))).toEqual([level, undefined, undefined, level]);
  });

  it('is not given up over a 400 about something else', async () => {
    const requests = script(refusal('The prompt is too long.'), jsonReply(dialect.body('b')));
    const { client } = clientOf(dialect);
    await expect(client.chat(USER, { effort: 'medium' })).rejects.toThrow('too long');
    await client.chat(USER, { effort: 'medium' });
    expect(requests.map(({ body }) => sent(body))).toEqual([level, level]);
  });
});

it('a model that refuses the temperature and the level is asked without both', async () => {
  const requests = script(refusal('`temperature` is not supported'), refusal('This model does not support the effort parameter.'), jsonReply(ANTHROPIC.body('a')));
  await clientOf(ANTHROPIC).client.chat(USER, { effort: 'high', temperature: 0.2 });
  expect(requests.map(({ body }) => ['temperature' in body!, 'output_config' in body!])).toEqual([[true, true], [false, true], [false, false]]);
});

describe('the effort level of the Claude Code command line', () => {
  let home = '';
  beforeEach(() => {
    runs.args.length = 0;
    runs.next.length = 0;
    home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-effort-')), 'claude-code');
    // Windows looks for the program on PATH after a failure: this one is there, whatever the computer has installed.
    fs.writeFileSync(path.join(path.dirname(home), process.platform === 'win32' ? 'claude.cmd' : 'claude'), '');
    vi.stubEnv('PATH', path.dirname(home));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(path.dirname(home), { recursive: true, force: true });
  });

  const cli = (): ClaudeCodeCliProvider =>
    new ClaudeCodeCliProvider({ get: () => ({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: null } }) } as never, () => home);
  const ANSWER: Run = { out: '{"type":"result","result":"Hi.","session_id":"s-1"}\n' };
  const levels = (): (string | null)[] => runs.args.map((args) => (args.includes('--effort') ? args[args.indexOf('--effort') + 1]! : null));

  it('rides as --effort when the call names one', async () => {
    runs.next.push(ANSWER, ANSWER);
    const provider = cli();
    await provider.chat(USER, { effort: 'high' });
    await provider.chat(USER);
    expect(levels()).toEqual(['high', null]);
  });

  it('starts once more without it when the program does not know the option, and remembers that', async () => {
    runs.next.push({ err: "error: unknown option '--effort'\n", code: 1 }, ANSWER, ANSWER);
    const provider = cli();
    await expect(provider.chat(USER, { effort: 'medium' })).resolves.toMatchObject({ text: 'Hi.' });
    expect(provider.capabilities().effort).toBeUndefined();
    await provider.chat(USER, { effort: 'medium' });
    expect(levels()).toEqual(['medium', null, null]);
  });

  it('reports any other failure as it is', async () => {
    runs.next.push({ err: 'Not logged in\n', code: 1 });
    await expect(cli().chat(USER, { effort: 'medium' })).rejects.toThrow('Not logged in');
    expect(levels()).toEqual(['medium']);
  });
});
