import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { MainAppSettings, ProfileInForce, TurnProfileRequest } from '../../../shared/plugin-api';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

/** What the engine hands the model of its own tools. */
type CallOptions = { readonly tools?: readonly { readonly name: string }[]; readonly onToolCall?: (name: string, argsJson: string) => Promise<string> };

const PIA: ProfileInForce = { id: 'pia', name: 'Pia', effort: 'medium', instructions: '', web: true };
const PROOFREADER: ProfileInForce = { id: 'p2', name: 'Proofreader', effort: 'low', instructions: 'Correct the spelling.', web: false };
const OPUS = { id: 'opus', provider: 'anthropic', baseUrl: '' };
const ALL = [PIA, PROOFREADER];

const ask = (overrides: Partial<AskRequest> = {}): AskRequest => ({ question: 'Hello?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: true, ...overrides });

function harness(call: (options: CallOptions) => Promise<void> = async () => undefined) {
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
    remove: async (path) => void files.delete(path),
  });
  let running: TurnProfileRequest = {};
  const settings = (as: TurnProfileRequest = running): MainAppSettings => {
    const profile = ALL.find(({ id }) => id === (as.profile ?? 'pia'));
    if (profile === undefined) {
      throw new Error('gone');
    }
    return { ...DEFAULT_APP_CONFIG, tools: { ...DEFAULT_APP_CONFIG.tools, vault: { ...DEFAULT_APP_CONFIG.tools.vault, write: 'auto' }, webSearch: { ...DEFAULT_APP_CONFIG.tools.webSearch, enabled: true } }, profile, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'anthropic', model: as.model?.id ?? (profile === PIA ? 'sonnet' : 'haiku') } };
  };
  const sent: { readonly effort: string | undefined; readonly text: string; readonly web: boolean }[] = [];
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
  };
  const engine = new ChatEngine(
    store,
    settings,
    async (messages, options) => {
      sent.push({ effort: options?.effort, text: JSON.stringify(messages), web: options?.externalTools === true });
      await call(options!);
      return { text: 'Answer.', toolTrace: [] };
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: true, imageAttachments: false, effort: 'default' }),
    ports,
  );
  const run = async (request: AskRequest): Promise<string> => {
    running = await engine.profileOf(request);
    return (await engine.ask(request)).chatPath;
  };
  return { engine, sent, files, run, store };
}

describe('the profile of a chat', () => {
  it('answers with its effort and its instructions, stays in the chat, and stands above what it said', async () => {
    const { sent, files, run, store } = harness();
    const chatPath = await run(ask({ profile: 'pia', pickedModel: null }));
    // The default one too: making another the default must not hand it this chat.
    expect(files.get(chatPath)).toContain('\nprofile: pia\n');
    await run(ask({ chatPath, profile: 'p2', pickedModel: null }));
    expect(files.get(chatPath)).toContain('\nprofile: p2\n');
    // From the phone nothing is named: the chat's own answers.
    await run(ask({ chatPath }));
    expect(sent.map(({ effort, text }) => [effort, text.includes('Correct the spelling.')])).toEqual([['medium', false], ['low', true], ['low', true]]);
    const answers = (await store.read(chatPath)).turns.filter(({ role }) => role === 'assistant');
    expect(answers.map(({ meta }) => [meta.model, meta.profile])).toEqual([['sonnet', undefined], ['haiku', 'Proofreader'], ['haiku', 'Proofreader']]);
    await run(ask({ chatPath, profile: 'pia', pickedModel: OPUS }));
    expect(files.get(chatPath)).toContain('\nprofile: pia\npickedModel: opus\npickedProvider: anthropic\n');
    expect((await store.read(chatPath)).frontmatter.pickedModel).toEqual(OPUS);
    files.set(chatPath, files.get(chatPath)!.replace('pickedProvider: anthropic\n', ''));
    expect((await store.read(chatPath)).frontmatter.pickedModel).toBeUndefined();
  });

  it('without the web nothing goes out, whatever the message asks for', async () => {
    const { sent, run } = harness();
    await run(ask({ profile: 'p2', pickedModel: null }));
    await run(ask({ profile: 'pia', pickedModel: null }));
    expect(sent.map(({ web }) => web)).toEqual([false, true]);
  });

  it('an errand, a reply in a comment and a review are of the default one, and leaves the chat its own; a deleted one is asked for, never replaced', async () => {
    const { engine, files, run, store } = harness();
    const chatPath = await run(ask({ profile: 'p2', pickedModel: null }));
    expect(await engine.profileOf(ask({ chatPath, reply: 'The thread.' }))).toEqual({});
    expect(await engine.profileOf(ask({ chatPath, review: 'The hand-over.' }))).toEqual({});
    await run(ask({ chatPath, reply: 'The thread.' }));
    expect(files.get(chatPath)).toContain('\nprofile: p2\n');
    files.set(chatPath, files.get(chatPath)!.replace('profile: p2', 'profile: gone'));
    expect(await engine.profileOf(ask({ chatPath }))).toEqual({ profile: 'gone' });
    expect((await engine.readsOf(chatPath, await store.read(chatPath))).mayReadPrivate).toBe(false);
    expect([await engine.mayReadPrivate(chatPath), await engine.mayReadPrivate('gone.md')]).toEqual([false, false]);
  });

  it('a page outside Drey reads who answers next', async () => {
    const { engine, run, store } = harness();
    const pia = await run(ask({ profile: 'pia', pickedModel: null }));
    const other = await run(ask({ profile: 'p2', pickedModel: OPUS }));
    expect([engine.answers(await store.read(pia)), engine.answers(await store.read(other))]).toEqual(['sonnet', 'Proofreader · opus']);
  });
});
