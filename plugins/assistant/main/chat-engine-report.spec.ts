import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../../shared/app-config';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmCapabilities, LlmChatResult, ToolSpec } from '../../../shared/llm';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** A report in a turn: handed over, kept with the answer until the owner says where it goes, and never lost with the turn. */
const REPORT = '# Models\n\nUp to 14B fits.';
const CALL = JSON.stringify({ path: 'Research/Models.md', text: REPORT, why: 'Two are there.' });
const ask = (overrides: Partial<AskRequest> = {}): AskRequest => ({ question: 'Write a report on models.', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...overrides });
const count = (text: string, what: string): number => text.split(what).length - 1;

type After = (result: string) => LlmChatResult;

function harness(after: After, write: 'off' | 'confirm' | 'auto' = 'confirm', filing = true) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config = normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm' }, tools: { vault: { write } } });
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: () => null,
    readAssetBase64: async () => null,
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    filing: () => (filing ? { check: async () => 'free' as const } : undefined),
  };
  const caps: LlmCapabilities = { tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false };
  const sent: { offered: boolean; prompt: string }[] = [];
  let call = true;
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages, options) => {
      const own = options as { tools?: readonly ToolSpec[]; onToolCall?: (name: string, args: string) => Promise<string> } | undefined;
      const offered = own?.tools?.some((tool) => tool.name === 'file_report') === true;
      sent.push({ offered, prompt: messages.map((message) => message.content ?? '').join('\n') });
      if (!call || !offered) {
        return { text: 'Yes.', toolTrace: [] };
      }
      call = false;
      return after(await own!.onToolCall!('file_report', CALL));
    },
    () => caps,
    ports,
  );
  const only = (): string => [...files.values()][0] ?? '';
  return { engine, store, sent, files, note: only, last: () => parseChatNote(only()).turns.at(-1)! };
}

const answered: After = (result) => ({
  text: 'In short: 14B.',
  toolTrace: [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'file_report', arguments: CALL } }] },
    { role: 'tool', tool_call_id: 'c1', content: result },
  ],
});

describe('a report in a turn', () => {
  it('waits with the answer, its text in the chat once; nothing is written into the vault', async () => {
    const h = harness(answered);
    await h.engine.ask(ask());
    expect(h.last()).toMatchObject({ text: 'In short: 14B.', tool: [{ kind: 'call' }, { kind: 'result' }, { kind: 'report', path: 'Research/Models.md', state: 'open', text: REPORT }] });
    expect(count(h.note(), 'Up to 14B fits.')).toBe(1);
    expect(h.files.size).toBe(1);
    expect(h.sent[0]!.prompt).toContain('it goes into a note with file_report');
  });

  it.each(['auto', 'confirm'] as const)('asks for the place whatever the rule for new notes (%s)', async (rule) => {
    const h = harness(answered, rule);
    await h.engine.ask(ask());
    expect(h.last().tool).toContainEqual(expect.objectContaining({ kind: 'report', state: 'open' }));
  });

  it.each([['the Assistant may not write', 'off', true], ['Drey cannot file', 'auto', false]] as const)('is neither offered nor named where %s', async (_case, rule, filing) => {
    const h = harness(answered, rule, filing);
    await h.engine.ask(ask());
    expect(h.sent[0]!.offered).toBe(false);
    expect(h.sent[0]!.prompt).not.toContain('file_report');
  });

  it.each([
    ['stopped', () => { throw Object.assign(new Error('stop'), { name: 'AbortError' }); }],
    ['failed', () => { throw new Error('the server went away'); }],
    ['without a word', () => ({ text: '', toolTrace: [] })],
  ] as [string, After][])('is kept when the turn is %s after it', async (_case, after) => {
    const h = harness(after);
    await h.engine.ask(ask());
    expect(h.last()).toMatchObject({ role: 'assistant', text: 'The report is ready.', tool: [expect.objectContaining({ kind: 'report', state: 'open', text: REPORT })] });
  });

  it('the next turn knows the text while it waits, and only its place once it is filed', async () => {
    const h = harness(answered);
    const { chatPath } = await h.engine.ask(ask());
    const { id } = h.last().tool.find((entry) => entry.kind === 'report') as { id: string };
    await h.engine.ask(ask({ chatPath, question: 'And speed?' }));
    expect(count(h.sent[1]!.prompt, 'Up to 14B fits.')).toBe(1);
    await h.store.settleReport(chatPath, { id }, { state: 'filed', vault: 'v1', path: 'Garden/M.md' });
    await h.engine.ask(ask({ chatPath, question: 'Thanks.' }));
    expect(h.sent[2]!.prompt).not.toContain('Up to 14B fits.');
    expect(h.sent[2]!.prompt).toContain('filed this as the note Garden/M.md');
  });
});
