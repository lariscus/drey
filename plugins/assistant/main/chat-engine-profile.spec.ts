import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../../shared/config/defaults';
import { VaultChatNoteStore } from '../../../shared/conversation/vault-store';
import type { MainAppSettings, ProfileInForce, TurnProfileRequest } from '../../../shared/plugin-api';
import type { AskRequest } from '../shared/ask';
import { ChatEngine, type ChatEnginePorts } from './chat-engine';

const PIA: ProfileInForce = { id: 'pia', name: 'Pia', effort: 'medium', instructions: '', web: true };
const PROOFREADER: ProfileInForce = { id: 'p2', name: 'Proofreader', effort: 'low', instructions: 'Correct the spelling.', web: false };
const ALL = [PIA, PROOFREADER];

const ask = (overrides: Partial<AskRequest> = {}): AskRequest => ({ question: 'Hello?', note: null, extraFiles: [], images: [], chatPath: null, noteKey: null, vaultIds: [], web: true, ...overrides });

function harness() {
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
    return { ...DEFAULT_APP_CONFIG, tools: { ...DEFAULT_APP_CONFIG.tools, webSearch: { ...DEFAULT_APP_CONFIG.tools.webSearch, enabled: true } }, profile, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'anthropic', model: as.model ?? (profile === PIA ? 'sonnet' : 'haiku') } };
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
    templateTools: () => null,
  };
  const engine = new ChatEngine(
    store,
    settings,
    async (messages, options) => {
      sent.push({ effort: options?.effort, text: JSON.stringify(messages), web: options?.externalTools === true });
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
    expect(files.get(chatPath)).not.toMatch(/profile/i);
    await run(ask({ chatPath, profile: 'p2', pickedModel: null }));
    expect(files.get(chatPath)).toContain('\nprofile: p2\n');
    // From the phone nothing is named: the chat's own answers.
    await run(ask({ chatPath }));
    expect(sent.map(({ effort, text }) => [effort, text.includes('Correct the spelling.')])).toEqual([['medium', false], ['low', true], ['low', true]]);
    const answers = (await store.read(chatPath)).turns.filter(({ role }) => role === 'assistant');
    expect(answers.map(({ meta }) => [meta.model, meta.profile])).toEqual([['sonnet', undefined], ['haiku', 'Proofreader'], ['haiku', 'Proofreader']]);
    await run(ask({ chatPath, profile: 'pia', pickedModel: 'opus' }));
    expect(files.get(chatPath)).toContain('\npickedModel: opus\n');
    expect(files.get(chatPath)).not.toContain('\nprofile:');
  });

  it('without the web nothing goes out, whatever the message asks for', async () => {
    const { sent, run } = harness();
    await run(ask({ profile: 'p2', pickedModel: null }));
    await run(ask({ profile: 'pia', pickedModel: null }));
    expect(sent.map(({ web }) => web)).toEqual([false, true]);
  });

  it('an errand, a reply in a comment and a review are of the default one, and a deleted one leaves the chat with it', async () => {
    const { engine, files, run } = harness();
    const chatPath = await run(ask({ profile: 'p2', pickedModel: null }));
    expect(await engine.profileOf(ask({ chatPath, reply: 'The thread.' }))).toEqual({});
    expect(await engine.profileOf(ask({ chatPath, review: 'The hand-over.' }))).toEqual({});
    files.set(chatPath, files.get(chatPath)!.replace('profile: p2', 'profile: gone'));
    expect(await engine.profileOf(ask({ chatPath }))).toEqual({});
    // One the window still showed is refused by the host, never replaced in silence.
    expect(await engine.profileOf(ask({ chatPath, profile: 'gone' }))).toEqual({ profile: 'gone' });
  });

  it('a page outside Drey reads who answers next', async () => {
    const { engine, run, store } = harness();
    const pia = await run(ask({ profile: 'pia', pickedModel: null }));
    const other = await run(ask({ profile: 'p2', pickedModel: 'opus' }));
    expect([engine.answers(await store.read(pia)), engine.answers(await store.read(other))]).toEqual(['sonnet', 'Proofreader · opus']);
  });
});
