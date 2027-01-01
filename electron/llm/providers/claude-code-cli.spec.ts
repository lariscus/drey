import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';

const spawned = vi.hoisted(() => [] as { exe: string; args: string[]; opts: { cwd?: string; shell?: boolean }; stdin: { read(): unknown } }[]);
/** What the program writes, one piece per write. */
const output = vi.hoisted(() => ({ pieces: [] as string[] }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: (exe: string, args: string[], opts: { cwd?: string; shell?: boolean }) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, exitCode: 0 });
    spawned.push({ exe, args, opts, stdin: child.stdin });
    setImmediate(() => {
      output.pieces.forEach((piece) => child.stdout.write(piece));
      setImmediate(() => child.emit('close', 0));
    });
    return child;
  },
}));

import { ClaudeCodeCliProvider } from './claude-code-cli';

/** The Assistant on the Claude Code command line reads nothing past Drey's check: it starts as closed as Pia's chat does. */
let home = '';
beforeEach(() => {
  spawned.length = 0;
  output.pieces = ['{"type":"result","result":"Hi.","session_id":"s-2"}\n'];
  home = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-cli-')), 'claude-code');
});
afterEach(() => fs.rmSync(path.dirname(home), { recursive: true, force: true }));

const provider = (): ClaudeCodeCliProvider =>
  new ClaudeCodeCliProvider({ get: () => ({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: null } }) } as never, () => home);
/** The value after `flag`, as the program gets it (the Windows shell drops a bare empty argument, so it is quoted there). */
const valueOf = (args: readonly string[], flag: string): string | undefined => {
  const at = args.indexOf(flag);
  return at < 0 ? undefined : args[at + 1] === '""' ? '' : args[at + 1];
};

describe('the Assistant on the Claude Code command line', () => {
  it('starts without tools, servers and settings of its own, and asks nobody', async () => {
    await provider().chat([{ role: 'user', content: 'Hello' }]);
    const { args, opts } = spawned[0]!;
    expect(valueOf(args, '--tools')).toBe('');
    if (opts.shell === true) {
      expect(args).not.toContain('');
    }
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--disable-slash-commands');
    // 'project' would still read a CLAUDE.md of any folder above, his user folder's too.
    expect(valueOf(args, '--setting-sources')).toBe('');
    expect(valueOf(args, '--permission-mode')).toBe('dontAsk');
  });

  it('runs in an empty folder, the same one every time, so a session is found again', async () => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'CLAUDE.md'), 'left behind');
    await provider().chat([{ role: 'user', content: 'Hello' }]);
    expect(fs.readdirSync(home)).toEqual(['settings.json']); // Drey's own, nothing left behind
    const answer = await provider().chat([{ role: 'user', content: 'And now?' }], { sessionRef: 's-1' });
    expect(answer).toMatchObject({ text: 'Hi.', sessionRef: 's-2' });
    expect(spawned.map((call) => call.opts.cwd)).toEqual([home, home]);
    expect(valueOf(spawned[1]!.args, '--resume')).toBe('s-1');
  });

  it('shows the thinking as it comes and keeps it with the answer, once', async () => {
    const event = (body: unknown): string => `${JSON.stringify({ type: 'stream_event', event: body })}\n`;
    const piece = (thinking: string): string => event({ type: 'content_block_delta', delta: { type: 'thinking_delta', thinking } });
    const begin = event({ type: 'content_block_start', content_block: { type: 'thinking' } });
    const whole = `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'First step.' }] } })}\n`;
    const end = output.pieces;
    output.pieces = [begin, piece('First '), piece('step.'), whole, begin, piece('Second.'), ...end];
    const seen: string[] = [];
    const answer = await provider().chat([{ role: 'user', content: 'Hello' }], { onDelta: () => undefined, onReasoning: (text) => seen.push(text) });
    expect(answer).toMatchObject({ text: 'Hi.', reasoning: 'First step.\n\nSecond.' });
    expect(seen.join('')).toBe('First step.\n\nSecond.');
    expect(valueOf(spawned[0]!.args, '--settings')).toBe('settings.json');

    output.pieces = [whole, ...end];
    expect((await provider().chat([{ role: 'user', content: 'Hello' }])).reasoning).toBe('First step.');
    output.pieces = [begin, piece(''), ...end];
    expect(await provider().chat([{ role: 'user', content: 'Hello' }])).not.toHaveProperty('reasoning');
  });

  it('gets pictures on its input with the words, still without a tool; a call without any is plain text', async () => {
    const attachments = [{ kind: 'image' as const, mediaType: 'image/png', base64: 'QUJD' }];
    await provider().chat([{ role: 'system', content: 'Rules' }, { role: 'user', content: 'What is on it?' }], { attachments });
    await provider().chat([{ role: 'user', content: 'Hello' }], { attachments: [] });
    const [pictured, plain] = spawned;
    expect(valueOf(pictured!.args, '--input-format')).toBe('stream-json');
    expect(valueOf(pictured!.args, '--tools')).toBe('');
    expect(JSON.parse(String(pictured!.stdin.read()))).toEqual({
      type: 'user',
      message: {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } },
          { type: 'text', text: 'Instructions:\nRules\n\nUser: What is on it?' },
        ],
      },
    });
    expect(plain!.args).not.toContain('--input-format');
    expect(String(plain!.stdin.read())).toBe('User: Hello');
    expect(provider().capabilities().imageAttachments).toBe(true);
  });

  it('says what the answer read, its cache included, and the window of the model that answered', async () => {
    const usage = { input_tokens: 4, cache_read_input_tokens: 60_000, cache_creation_input_tokens: 2_000, output_tokens: 300 };
    const modelUsage = { small: { inputTokens: 900, contextWindow: 100_000 }, main: { inputTokens: 4, cacheReadInputTokens: 60_000, contextWindow: 200_000 } };
    output.pieces = [`${JSON.stringify({ type: 'result', result: 'Hi.', usage, modelUsage })}\n`];
    expect(await provider().chat([{ role: 'user', content: 'Hello' }])).toMatchObject({
      usage: { inputTokens: 4, cacheReadTokens: 60_000, cacheCreationTokens: 2_000, outputTokens: 300 },
      contextWindow: 200_000,
    });
  });

  it('says when the output limit cut the answer', async () => {
    output.pieces = ['{"type":"assistant","message":{"content":[{"type":"text","text":"Half"}],"stop_reason":"max_tokens"}}\n', '{"type":"result","result":"Half"}\n'];
    expect(await provider().chat([{ role: 'user', content: 'Hello' }])).toMatchObject({ text: 'Half', truncated: true });
  });

  it('fails when the program ends well before its answer does', async () => {
    output.pieces = ['{"type":"assistant","message":{"content":[{"type":"text","text":"Half"}]}}\n'];
    await expect(provider().chat([{ role: 'user', content: 'Hello' }])).rejects.toMatchObject({ name: 'LlmError', code: 'bad-reply' });
  });

  it('takes a last line without its line break', async () => {
    output.pieces = ['{"type":"result",', '"result":"Hi."}'];
    expect((await provider().chat([{ role: 'user', content: 'Hello' }])).text).toBe('Hi.');
  });
});
