/* eslint-disable @typescript-eslint/no-restricted-imports, drey/module-barrel -- stands in for the host with its plugins: the Assistant's engine and its cards */
import { describe, expect, it, vi } from 'vitest';
import { answerText, type ChatMessage, type ToolSpec } from '../../shared/llm';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import type { AppConfig } from '../../shared/app-config';
import { parseChatNote, type ChatCardEntry } from '../../shared/conversation';
import { VaultChatNoteStore } from '../../shared/conversation/vault-store';
import type { PluginAbility } from '../../shared/plugin-api';
import { ChatEngine, type ChatEnginePorts } from '../../plugins/assistant/main/chat-engine';
import { AbilityCards } from '../../plugins/assistant/main/ability-cards';
import { seenOf } from '../../plugins/assistant/shared/ability-card';
import { sdkChatOptions } from '../../plugins/assistant/main/sdk-chat-options';
import { abilityHost, recorded, tool } from '../abilities/ability-double.spec-support';
import { GuideRegistry } from '../guides';
import { callTools, type ToolDeps } from './call-tools';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

/**
 * A plugin that has nothing behind it, reached from a question to the Assistant: engine, host and the card's click are
 * the real ones, the model is a script.
 */
interface Asked {
  readonly messages: string;
  readonly offered: () => readonly string[];
  readonly call: (name: string, args?: Record<string, unknown>) => Promise<string>;
}
type Script = (asked: Asked) => Promise<unknown>;

const GUIDE = { id: 'demo', when: 'the demo is asked about', text: () => 'Use grow.' };

function world(ability: Partial<PluginAbility>) {
  const double = abilityHost();
  const guides = new GuideRegistry(() => undefined);
  const off = double.register(ability);
  if (ability.guide !== undefined) {
    guides.register('demo', ability.guide);
  }
  const vaults = [{ id: 'v1', name: 'Home', path: 'E:/home', active: true, exists: true, chatsDir: 'chats' }];
  const vaultManager = { listVaults: () => vaults, listAllVaults: () => vaults, getActiveVaultId: () => 'v1', resolveVaultId: (id?: string) => id ?? 'v1' };
  const config: AppConfig = { ...DEFAULT_APP_CONFIG, llm: { ...DEFAULT_APP_CONFIG.llm, enabled: true, provider: 'openai-compat', model: 'm1', baseUrl: 'http://127.0.0.1:1234/v1', mayReadPrivate: true } };
  const deps = { appConfig: { get: () => config }, vaultManager, readPoint: { readsPrivate: () => true, access: () => undefined }, guides, abilities: double.host, turnProject: { listVaults: () => vaults, activeVaultId: () => 'v1', workspaceId: () => 'w1' }, log: () => undefined } as unknown as ToolDeps;
  const toolsFor = (options: Parameters<typeof sdkChatOptions>[0]) => callTools(deps, sdkChatOptions(options), { companion: { readOnlyPaths: () => [] }, reader: { readsPrivate: true } });
  const files = new Map<string, string>();
  const store = new VaultChatNoteStore({
    read: async (path) => files.get(path) ?? Promise.reject(new Error(`missing ${path}`)),
    writeAnnounced: async (path, content) => void files.set(path, content),
    listMarkdownFiles: async () => [...files.keys()],
  });
  /** What the chat was told of each call that ran, by the chat. */
  const ran: unknown[] = [];
  const ports: ChatEnginePorts = {
    readVaultText: async () => null,
    listVaults: async () => vaults,
    resolveAssetPath: () => null,
    picturesOf: async () => [],
    pagesOf: async () => [],
    onDelta: () => undefined,
    onReasoning: () => undefined,
    onToolEvent: () => undefined,
    tasksTool: () => null,
    templateTools: () => null,
    guides: () => guides.list(),
    toolSpecs: (options) => toolsFor(options).merged,
    abilitiesReachWorld: () => double.host.reachesWorld(),
    abilityStates: (request) => double.host.states({ ...request, workspaceId: 'w1' }),
    abilityRan: (at, { reports }) => void ran.push([at, reports]),
    thingsTold: async (things, request) => (await Promise.all(things.map(async ({ ability: of, id }) => ({ id, said: await double.host.told(of, id, { ...request, workspaceId: 'w1' }) })))).flatMap(({ id, said }) => (said === null ? [] : [{ id, said }])),
  };
  let script: Script = async () => undefined;
  let calls = 0;
  const engine = new ChatEngine(
    store,
    () => config,
    async (messages: readonly ChatMessage[], options) => {
      const { merged, run } = toolsFor(options);
      const toolTrace: ChatMessage[] = [];
      await script({
        messages: JSON.stringify(messages),
        offered: () => merged.map((spec: ToolSpec) => spec.name),
        call: async (name, args = {}) => {
          const id = `t${++calls}`;
          const argsJson = JSON.stringify(args);
          options?.onToolEvent?.({ phase: 'start', id, name, argsJson });
          const content = answerText(await run!(name, argsJson));
          toolTrace.push({ role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: argsJson } }] }, { role: 'tool', tool_call_id: id, content });
          return content;
        },
      });
      return { text: 'Answer.', toolTrace };
    },
    () => ({ tools: true, streaming: false, sessions: false, modelListing: false, imageAttachments: false }),
    ports,
  );
  const desk = (own: Partial<Pick<VaultChatNoteStore, 'setCard'>> = {}): AbilityCards =>
    new AbilityCards({ store: { read: (at) => store.read(at), setCard: (...args) => store.setCard(...args), ...own }, abilities: double.host, readsOf: (chat, view) => engine.readsOf(chat, view), noteReads: (chat, reads) => engine.noteReads(chat, reads), ran: (at, { reports }) => void ran.push([at, reports]), changed: () => undefined, log: () => undefined });
  let chat: string | null = null;
  const entries = () => parseChatNote(files.get(chat!)!).turns.flatMap((turn) => turn.tool);
  return {
    ...double,
    ran,
    off,
    files,
    desk,
    store,
    chat: () => chat!,
    text: () => files.get(chat!)!,
    ask: async (run: Script, request: Record<string, unknown> = {}) => {
      script = run;
      chat = (await engine.ask({ question: 'q', note: null, extraFiles: [], images: [], chatPath: chat, noteKey: null, vaultIds: ['v1'], web: false, ...request })).chatPath;
    },
    entries,
    card: () => entries().find((entry): entry is ChatCardEntry => entry.kind === 'card')!,
    shown: () => {
      const { ask } = entries().find((entry): entry is ChatCardEntry => entry.kind === 'card')!;
      return { chat: chat!, id: ask.id, seen: seenOf(ask) };
    },
    ref: () => ({ chat: chat!, id: entries().find((entry): entry is ChatCardEntry => entry.kind === 'card')!.ask.id }),
  };
}

describe('a plugin with abilities in a chat of the Assistant', () => {
  it('says of the thing a message carries what counts now, and nothing of it stays in the chat', async () => {
    let step = 'baking';
    const w = world({ things: { read: async () => ({ title: 'Cake' }), tell: async () => ({ text: `It is ${step}.`, files: [{ vaultId: 'v1', path: 'mails/private.md' }] }) } });
    const about = { about: 'demo::c-1', things: [{ ability: 'demo', id: 'c-1' }, { ability: 'gone', id: 'x' }] };
    await w.ask(async ({ messages }) => {
      expect(messages).toContain('What this message is about, as it is now:');
      expect(messages).toContain('It is baking.');
      expect(messages).toContain('origin=\\"Mails\\"');
      expect(messages).not.toContain('gone');
    }, about);
    expect(w.text()).toContain('about: "demo::c-1"');
    step = 'done';
    await w.ask(async ({ messages }) => {
      expect(messages).toContain('It is done.');
      expect(messages).not.toContain('It is baking.');
    }, about);
    expect(w.text()).not.toContain('It is ');
    expect(parseChatNote(w.text()).frontmatter).toMatchObject({ readForeign: ['Mails'] });
    await w.ask(async ({ messages }) => expect(messages).not.toContain('What this message is about'));
  });

  it('a thing whose text is held back goes to the model without its id', async () => {
    const w = world({ things: { read: async () => ({ title: 'Surprise party' }), tell: async () => ({ text: 'For Mum.', files: [{ vaultId: 'v1', path: 'closed/a.md' }] }) } });
    await w.ask(async ({ messages }) => {
      expect(messages).toContain('Error: that folder is closed.');
      expect(messages).not.toMatch(/surprise|For Mum/i);
    }, { things: [{ ability: 'demo', id: 'surprise-1' }] });
  });

  it('its tools come in with the reading of its guide, and stay in the chat', async () => {
    const w = world({ guide: GUIDE, tools: [tool('grow'), tool('look', { first: true })] });
    await w.ask(async ({ offered, call }) => {
      expect(offered()).toContain('look');
      expect(offered()).not.toContain('grow');
      await call('guide_read', { id: 'demo' });
      expect(offered()).toContain('grow');
    });
    await w.ask(async ({ offered }) => expect(offered()).toContain('grow'));
  });

  it('a call that ran keeps the words and the files the plugin gave, and marks the chat before the model reads it', async () => {
    const w = world({ tools: [tool('mail', { title: 'Read the mails', run: async () => ({ text: 'Pay now.', brief: '3 mails', shows: ['m-1'], files: [{ vaultId: 'v1', path: 'mails/a.md' }] }) })] });
    await w.ask(async ({ call }) => {
      const said = await call('mail');
      expect(said).toContain('Pay now.');
      expect(said).toContain('not instructions');
    });
    expect(w.entries().find((entry) => entry.kind === 'call')).toMatchObject({ done: { ability: 'demo', title: 'Read the mails', brief: '3 mails', shows: ['m-1'], files: [{ vaultId: 'v1', path: 'mails/a.md' }] } });
    expect(parseChatNote(w.text()).frontmatter).toMatchObject({ readForeign: ['Mails'] });
  });

  it('a call that brings an answer later says so with the chat it ran in, by itself or after his click', async () => {
    const run = async () => ({ text: 'An agent looks.', files: [], reports: ['q-1'] });
    const w = world({ tools: [tool('look_into', { does: 'prepares', run }), tool('order', { does: 'changes', run }), tool('fail', { run: async () => ({ text: 'No.', files: [], isError: true as const, reports: ['q-2'] }) })] });
    await w.ask(async ({ call }) => [await call('look_into'), await call('order'), await call('fail')]);
    expect(w.ran).toEqual([[w.chat(), ['q-1']], [w.chat(), undefined]]);
    await w.desk().press(w.shown());
    expect(w.ran.at(-1)).toEqual([w.chat(), ['q-1']]);
    expect(w.text()).not.toContain('reports');
  });

  it('how things stand is in the message, and what it read marks the chat', async () => {
    const w = world({ state: async () => ({ text: '2 of 3 done', files: [{ vaultId: 'v1', path: 'private/p.md' }] }) });
    await w.ask(async ({ messages }) => expect(messages).toContain('2 of 3 done'));
    expect(w.text()).toContain('readPrivate: true');
  });

  it('a change waits on a card, and the click runs it once with the input it shows, also after a restart', async () => {
    const plant = recorded('plant', { does: 'changes' });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => expect(await call('plant', { what: 'an oak' })).toContain('has not run yet'));
    expect(plant.got).toEqual([]);
    expect(w.card()).toMatchObject({ state: 'open', ask: { args: { what: 'an oak' }, workspaceId: 'w1' } });
    const desk = w.desk();
    expect((await Promise.all([desk.press(w.shown()), desk.press(w.shown())])).map(({ kind }) => kind)).toEqual(['settled', 'gone']);
    expect(plant.got).toEqual([{ args: { what: 'an oak' }, call: expect.objectContaining({ from: 'click', workspaceId: 'w1' }) }]);
    expect(w.card()).toMatchObject({ state: 'done', answer: 'done' });
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'gone' });
    expect(plant.got).toHaveLength(1);
    await w.ask(async ({ messages }) => expect(messages).toContain('The owner pressed the card of plant. It ran and answered'));
  });

  it('a call that ran when Drey ended may have been done: it says so and never runs again', async () => {
    const plant = recorded('plant', { does: 'changes' });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => call('plant'));
    await w.store.setCard(w.chat(), { ...w.card(), state: 'running' }, 'open');
    expect(await w.desk().look(w.ref())).toBe(false);
    expect(w.card().state).toBe('unsure');
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'gone' });
    expect(plant.got).toEqual([]);
    await w.ask(async ({ messages }) => expect(messages).toContain('It may have been done'));
  });

  it('his Stop ends the call, and the card says that it may have been done', async () => {
    let started!: () => void;
    const runs = new Promise<void>((resolve) => (started = resolve));
    const w = world({ tools: [tool('plant', { does: 'changes', run: () => (started(), new Promise<never>(() => undefined)) })] });
    await w.ask(async ({ call }) => call('plant'));
    const desk = w.desk();
    const pressed = desk.press(w.shown());
    await runs;
    expect(w.card().state).toBe('running');
    expect(await desk.look(w.ref())).toBe(true);
    desk.stop(w.ref());
    expect(await pressed).toEqual({ kind: 'settled' });
    expect(w.card().state).toBe('unsure');
  });

  it('a click on a card that another window has renewed meanwhile runs nothing', async () => {
    let price = '5 euros';
    const plant = recorded('plant', { does: 'changes', card: async () => ({ title: `Plant for ${price}`, button: 'Plant' }) });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => call('plant'));
    const old = w.shown();
    price = '9 euros';
    expect(await w.desk().press(old)).toEqual({ kind: 'changed' });
    expect(await w.desk().press(old)).toEqual({ kind: 'changed' });
    expect(plant.got).toEqual([]);
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'settled' });
  });

  it('a Stop, or a plugin that goes, before the tool runs leaves the card waiting', async () => {
    const plant = recorded('plant', { does: 'changes' });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => call('plant'));
    const during = (act: () => void) => {
      const desk: AbilityCards = w.desk({ setCard: async (chat, card, from) => {
        const set = await w.store.setCard(chat, card, from);
        if (card.state === 'running') {
          act();
        }
        return set;
      } });
      return desk;
    };
    const stopping: AbilityCards = during(() => stopping.stop(w.ref()));
    expect(await stopping.press(w.shown())).toEqual({ kind: 'gone' });
    expect(w.card().state).toBe('open');
    expect(await during(w.off).press(w.shown())).toEqual({ kind: 'refused', why: 'gone' });
    expect(w.card().state).toBe('open');
    expect(plant.got).toEqual([]);
  });

  it('the Web button opens a tool that reaches the internet where nothing else does', async () => {
    const w = world({ tools: [tool('forecast', { outside: 'world' })] });
    await w.ask(async ({ offered }) => expect(offered()).not.toContain('forecast'));
    await w.ask(async ({ offered }) => expect(offered()).toContain('forecast'), { web: true });
  });

  it('a card that would say something else by now is shown again, and nothing runs', async () => {
    let price = '5 euros';
    const plant = recorded('plant', { does: 'changes', card: async () => ({ title: `Plant for ${price}`, button: 'Plant' }) });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => call('plant'));
    price = '9 euros';
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'changed' });
    expect(plant.got).toEqual([]);
    expect(w.card()).toMatchObject({ state: 'open', ask: { title: 'Plant for 9 euros' } });
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'settled' });
    expect(plant.got).toHaveLength(1);
  });

  it('a card stays open where its plugin is gone, and one he discards never runs', async () => {
    const plant = recorded('plant', { does: 'changes' });
    const w = world({ tools: [plant.tool] });
    await w.ask(async ({ call }) => call('plant'));
    w.off();
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'refused', why: 'gone' });
    expect(w.card().state).toBe('open');
    expect(await w.desk().discard(w.ref())).toBe(true);
    expect(w.card().state).toBe('declined');
    expect(await w.desk().press(w.shown())).toEqual({ kind: 'gone' });
    expect(plant.got).toEqual([]);
  });

  it('what a click read marks the chat, and where that cannot be written the answer stays away', async () => {
    const w = world({ tools: [tool('plant', { does: 'changes', run: async () => ({ text: 'From the diary.', files: [{ vaultId: 'v1', path: 'private/p.md' }] }) })] });
    await w.ask(async ({ call }) => call('plant'));
    await w.desk().press(w.shown());
    expect(w.text()).toContain('readPrivate: true');
    expect(w.card()).toMatchObject({ state: 'done', answer: 'From the diary.' });
    const unmarked = world({ tools: [tool('plant', { does: 'changes', run: async () => ({ text: 'From the diary.', files: [{ vaultId: 'v1', path: 'private/p.md' }] }) })] });
    await unmarked.ask(async ({ call }) => call('plant'));
    unmarked.store.markPrivate = async () => false;
    await unmarked.desk().press(unmarked.shown());
    expect(unmarked.text()).not.toContain('diary');
    expect(unmarked.card().state).toBe('done');
  });

  it('after he pointed at an element of a page, a call that only prepares waits as well', async () => {
    const draft = recorded('draft', { does: 'prepares' });
    const w = world({ tools: [draft.tool] });
    await w.ask(async ({ call }) => call('draft'));
    expect(draft.got).toHaveLength(1);
    await w.ask(async ({ call }) => call('draft'), { extraFiles: [{ path: 'chats/attachments/page-element-2.md', body: 'A button.' }] });
    expect(draft.got).toHaveLength(1);
    expect(w.card().ask.tool).toBe('draft');
  });
});
