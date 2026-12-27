import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG, normalizeAppConfig } from '../../../shared/app-config';
import { parseChatNote } from '../../../shared/conversation';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmChatResult } from '../../../shared/llm';
import { withPartial } from '../../../shared/llm/partial-result';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** An answer whose tool rounds were used up: the chat note keeps it for *Continue*, and the next turn is told to go on. */
const ask = (own: Partial<AskRequest> = {}): AskRequest => ({ question: 'Compare the papers.', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: ['v1'], web: false, ...own });

function harness(replies: (LlmChatResult | Error)[] = [{ text: 'Three of nine read.', toolBudgetExhausted: true }, { text: 'All nine compared.' }], tools = true) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config = normalizeAppConfig({ llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'lmstudio', model: 'm' } });
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'Home', active: true }],
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
  };
  const prompts: string[] = [];
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages) => {
      prompts.push(String(messages.at(-1)?.content));
      const reply = replies.shift()!;
      return reply instanceof Error ? Promise.reject(reply) : reply;
    },
    () => ({ tools, streaming: false, sessions: false, modelListing: true, imageAttachments: false }),
    ports,
  );
  const turns = (path: string) => parseChatNote(files.get(path)!).turns;
  return { engine, prompts, files, turns, meta: (path: string) => turns(path).at(-1)?.meta };
}

describe('an answer whose tool rounds were used up', () => {
  it('is kept as one, and Continue tells the model to go on from there', async () => {
    const { engine, prompts, meta } = harness();
    const { chatPath } = await engine.ask(ask());
    expect(meta(chatPath)?.roundsUsedUp).toBe(true);
    await engine.ask(ask({ question: 'Continue', chatPath, goOn: true }));
    expect(prompts.map((prompt) => prompt.includes('GO ON:'))).toEqual([false, true]);
    expect(meta(chatPath)?.roundsUsedUp).toBeUndefined();
  });
});

describe('a model that fails', () => {
  const trace: LlmChatResult['toolTrace'] = [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'vault_edit', arguments: '{"path":"a.md"}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'Changed a.md.' },
  ];
  const failure = (partial: LlmChatResult): Error => withPartial(new Error('HTTP 500: overloaded'), partial) as Error;

  it('after its tools ran leaves the question, what they did and the reason, and Continue goes on', async () => {
    const { engine, prompts, turns } = harness([failure({ text: '', toolTrace: trace }), { text: 'All nine compared.' }]);
    const { chatPath } = await engine.ask(ask());
    expect(turns(chatPath)).toMatchObject([{ role: 'user', text: 'Compare the papers.' }, { role: 'assistant', meta: { brokeOff: 'HTTP 500: overloaded' }, tool: [{ kind: 'call', name: 'vault_edit' }, { kind: 'result', content: 'Changed a.md.' }] }]);
    await engine.ask(ask({ question: 'Continue', chatPath, goOn: true }));
    expect(prompts[1]).toContain('GO ON:');
    expect(turns(chatPath)).toHaveLength(4);
  });

  it('before any tool ran leaves no chat, and a question from a comment fails as before', async () => {
    const { engine, files, turns } = harness([new Error('HTTP 500'), failure({ text: '', toolTrace: trace })]);
    await expect(engine.ask(ask())).rejects.toThrow('HTTP 500');
    await expect(engine.ask(ask({ reply: 'the thread' }))).rejects.toThrow('overloaded');
    expect([...files.keys()].flatMap((path) => turns(path))).toEqual([]);
  });
});

describe('a PDF of the message', () => {
  const pdf = { path: 'a.pdf', body: '[named only: PDF, 2 KB, 3 pages]', vaultId: 'v1' };

  it('is left out, and said so, where the model has no tool to open it', async () => {
    const { engine, prompts } = harness([{ text: 'Which paper?' }], false);
    expect((await engine.ask(ask({ extraFiles: [pdf, { path: 'b.md', body: 'words', vaultId: 'v1' }] }))).refused).toEqual([{ path: 'a.pdf', reason: 'unsupported' }]);
    expect(prompts[0]).toContain('b.md');
    expect(prompts[0]).not.toContain('a.pdf');
  });

  it('is named where it can be read', async () => {
    const { engine, prompts } = harness([{ text: 'Read.' }]);
    expect((await engine.ask(ask({ extraFiles: [pdf] }))).refused).toBeUndefined();
    expect(prompts[0]).toContain('FILE (a.pdf): [named only: PDF');
  });
});
