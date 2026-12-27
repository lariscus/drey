import { describe, expect, it } from 'vitest';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { LlmChatResult } from '../../../shared/llm';
import { cancelledError } from '../../../shared/abort';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import type { AskRequest } from '../shared/ask';
import strings from '../strings.en.json';
import { ChatEngine, type ChatEnginePorts, type ChatFn } from './chat-engine';

/** What of a turn reaches the model, what is said when something does not, and what a cut answer may still do. */
type Sent = NonNullable<Parameters<ChatFn>[1]>;

const ask = (over: Partial<AskRequest> = {}): AskRequest => ({ question: 'Q', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: false, ...over });

function world(over: { readonly ports?: Partial<ChatEnginePorts>; readonly images?: boolean; readonly answer?: LlmChatResult } = {}) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, text) => void files.set(path, text),
    remove: async (path) => void files.delete(path),
    listMarkdownFiles: async () => [...files.keys()],
  });
  const config = structuredClone({ ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, model: 'm', mayReadPrivate: true } });
  const sent: Sent[] = [];
  const prompts: string[] = [];
  const ports = {
    readVaultText: async () => null,
    listVaults: async () => [{ id: 'v1', name: 'V', active: true }],
    activeVaultId: async () => 'v1',
    sentence: (key: string) => (strings as Record<string, string>)[key] ?? key,
    resolveAssetPath: (path: string, vaultId?: string) => (path.startsWith('gone') ? null : `C:/${vaultId ?? 'active'}/${path}`),
    picturesOf: async (absolutes: readonly string[]) => absolutes.map((absolute) => (absolute.includes('locked') ? null : { kind: 'image', mediaType: 'image/jpeg', base64: absolute })),
    pagesOf: async (absolute: string, count: number) => Array.from({ length: count }, (_, at) => ({ kind: 'image', mediaType: 'image/jpeg', base64: `${absolute}#${at + 1}` })),
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    ...over.ports,
  } as unknown as ChatEnginePorts;
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages, options) => {
      sent.push(options ?? {});
      prompts.push(JSON.stringify(messages));
      return over.answer ?? { text: 'Answer.' };
    },
    () => ({ tools: false, streaming: false, sessions: false, modelListing: false, imageAttachments: over.images !== false }),
    ports,
  );
  return { engine, sent, prompts, config, files };
}

describe('the images of a turn', () => {
  it('that the model does not get are named with their reason; the others go, read in the vault they were judged in', async () => {
    const w = world();
    const result = await w.engine.ask(ask({ images: ['a.png', 'gone.png', 'locked.png', 'b.tiff'], imageVaults: { 'a.png': 'v2' } }));
    expect(w.sent[0]!.attachments).toEqual([{ kind: 'image', mediaType: 'image/jpeg', base64: 'C:/v2/a.png' }]);
    expect(result.refused).toEqual([
      { path: 'gone.png', reason: 'missing' },
      { path: 'locked.png', reason: 'unreadable' },
      { path: 'b.tiff', reason: 'unsupported' },
    ]);
  });

  it('hold the first pages of a scan, for a model without tools; four pictures in all', async () => {
    const scan = { path: 'a.pdf', body: '[named only: PDF, 2 KB, 19 pages. It has no text Drey can read: its pages are pictures (a scan) or empty]', vaultId: 'v1' };
    const w = world();
    const result = await w.engine.ask(ask({ images: ['a.png', 'b.png'], extraFiles: [scan, { ...scan, path: 'b.pdf' }] }));
    expect(w.sent[0]!.attachments!.map((one) => one.base64)).toEqual(['C:/active/a.png', 'C:/active/b.png', 'C:/v1/a.pdf#1', 'C:/v1/a.pdf#2']);
    expect(w.prompts[0]).toContain('pages 1 to 2 are attached to this message as pictures');
    expect(result.refused).toEqual([{ path: 'b.pdf', reason: 'over-budget' }]);
    const blind = world({ ports: { pagesOf: async () => null } });
    expect((await blind.engine.ask(ask({ extraFiles: [scan] }))).refused).toEqual([{ path: 'a.pdf', reason: 'blind' }]);
    expect(blind.sent[0]!.attachments).toBeUndefined();
  });

  it('are named when the model sees none, and when that could not be found out; a stop ends the turn', async () => {
    const refusedBy = async (picturesOf: ChatEnginePorts['picturesOf']) => (await world({ ports: { picturesOf } }).engine.ask(ask({ images: ['a.png'] }))).refused;
    expect(await refusedBy(async () => null)).toEqual([{ path: 'a.png', reason: 'blind' }]);
    expect(await refusedBy(() => Promise.reject(new Error('HTTP 429')))).toEqual([{ path: 'a.png', reason: 'unchecked' }]);
    await expect(refusedBy(() => Promise.reject(cancelledError()))).rejects.toThrow(/cancelled/);
  });

  it('are named when the provider takes none, and nothing is said when all went', async () => {
    const none = world({ images: false });
    expect((await none.engine.ask(ask({ images: ['a.png'] }))).refused).toEqual([{ path: 'a.png', reason: 'unsupported' }]);
    expect(none.sent[0]!.attachments).toBeUndefined();
    expect(await world().engine.ask(ask({ images: ['a.png'] }))).not.toHaveProperty('refused');
  });
});

describe('the connection a turn was judged for', () => {
  it.each([{ provider: 'openrouter' as const }, { baseUrl: 'https://elsewhere.test' }, { model: 'other' }, { mayReadPrivate: false }])('changed to %j while the turn was prepared: nothing is sent', async (change) => {
    const w = world({ ports: { picturesOf: async () => (Object.assign(w.config.llm, change), [{ kind: 'image', mediaType: 'image/jpeg', base64: 'QUJD' }]) } });
    await expect(w.engine.ask(ask({ images: ['a.png'] }))).rejects.toThrow(/connection changed/);
    expect(w.sent).toEqual([]);
  });
});

describe('an answer the output limit cut', () => {
  const cut = '```document\n# A\n\n```js\nlet a;\n```\nHalf a';
  const note = { path: 'a.md', body: '# A\n\nAll of it.\n' };

  it('proposes no change: what it holds of the document is not the document', async () => {
    expect((await world({ answer: { text: cut } }).engine.ask(ask({ note }))).outcome.kind).toBe('edit');
    const { outcome } = await world({ answer: { text: cut, truncated: true } }).engine.ask(ask({ note }));
    expect(outcome).toEqual({ kind: 'answer', text: cut });
  });
});
