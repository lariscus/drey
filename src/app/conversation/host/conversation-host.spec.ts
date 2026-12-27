// @vitest-environment jsdom
import * as autocomplete from '@codemirror/autocomplete';
import * as state from '@codemirror/state';
import * as view from '@codemirror/view';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type {
  ConversationStrip,
  ConversationTarget,
  ContextDraft,
  ConversationThread,
  PluginWidgetContrib,
  SlashSource,
  TranscriptEntry,
  TurnHandle,
  TurnRequest,
} from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { CONVERSATION_PANEL, activateConversationHost } from './conversation-host';
import type { ConversationPrivacy } from '../../../../shared/conversation';
import { DRAFT_PREFIX } from './draft-disk';
import { memoryStorage } from './draft-storage-fake';

/**
 * req-938, req-945 B2: the one conversation host — Pia's conversation in a panel of the base,
 * started on her day, reached by `conversations.select`, her commands in the `/` menu, a message sent as typed.
 */

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** jsdom has none; the stub goes again after this file, so no later spec measures through it (review of req-943). */
const realResizeObserver = globalThis.ResizeObserver;
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
});
afterAll(() => {
  globalThis.ResizeObserver = realResizeObserver;
});

function pia(): ConversationTarget & { readonly sent: string[] } {
  const sent: string[] = [];
  let thread: ConversationThread = { id: 's-1', title: 'Today', messages: [{ id: 'm-1', role: 'agent', text: 'Morning.' }] };
  return {
    sent,
    id: 't.mc',
    label: 'Pia',
    dayTopic: 'day',
    stops: true,
    thread: () => Promise.resolve(thread),
    send: (text: string) => {
      sent.push(text);
      thread = { ...thread, messages: [...thread.messages, { id: `u-${sent.length}`, role: 'user', text }] };
      return Promise.resolve(thread);
    },
    act: () => Promise.resolve(thread),
    newThread: () => Promise.resolve({ id: null, title: 'New chat', messages: [] }),
    commands: () => [{ id: 'fresh', label: 'Start a fresh session' }],
    runCommand: () => Promise.resolve(thread),
  } as unknown as ConversationTarget & { readonly sent: string[] };
}

function world(initial: readonly ConversationTarget[]) {
  let hold = false;
  const cancelled: string[] = [];
  let targets = [...initial];
  const targetListeners = new Set<() => void>();
  let selectListener: (id: string, topic?: string, chat?: string | null) => void = () => undefined;
  const strips: ConversationStrip[] = [];
  const sources: SlashSource[] = [];
  let widget: PluginWidgetContrib | null = null;
  const revealed: string[] = [];
  let entries: readonly TranscriptEntry[] = [];
  // The registry a turn reaches (no Vault chip, owner 2026-12-20).
  const registry = [
    { id: 'notes', name: 'Notes', active: true },
    { id: 'work', name: 'Work', active: false },
  ];
  const drafts: ContextDraft[] = [];
  const vaultListeners = new Set<() => void>();
  const api = {
    i18n,
    vault: { listVaults: () => Promise.resolve(registry), onChanged: (listener: () => void) => (vaultListeners.add(listener), () => vaultListeners.delete(listener)) },
    editor: { cm: { view, state, autocomplete } },
    dictation: { available: false, start: () => Promise.resolve({ ok: true }) },
    links: { onChange: () => () => undefined },
    documents: { active: () => null, focus: () => null, get: () => null, onChange: () => () => undefined, open: () => Promise.resolve() },
    llm: { onCapabilitiesChanged: () => () => undefined },
    settings: { get: () => Promise.resolve(false), set: () => Promise.resolve() },
    ui: {
      registerWidget: (contrib: PluginWidgetContrib) => {
        widget = contrib;
        return () => undefined;
      },
      revealWidget: (id: string) => revealed.push(id),
      refreshStatus: () => undefined,
      state: (spec: { text: string }) => Object.assign(document.createElement('p'), { textContent: spec.text }),
      createTranscript: () => ({
        element: document.createElement('div'),
        update: (next: readonly TranscriptEntry[]) => {
          entries = next;
        },
        dispose: () => undefined,
      }),
    },
    conversations: {
      registerCardRenderer: () => () => undefined,
      cardRenderer: () => null,
      onCardRenderers: () => () => undefined,
      targets: () => targets,
      onTargetsChange: (listener: () => void) => {
        targetListeners.add(listener);
        return () => targetListeners.delete(listener);
      },
      onSelect: (listener: (id: string, topic?: string, chat?: string | null) => void) => {
        selectListener = listener;
        return () => undefined;
      },
      registerSlashSource: (source: SlashSource) => {
        sources.push(source);
        return () => undefined;
      },
      models: () => Promise.resolve(null),
      slash: () => Promise.resolve([]),
      // req-944: no plugin chip and no `@` source while the Assistant is off.
      composerChips: () => [],
      onComposerChips: () => () => undefined,
      mentions: () => Promise.resolve([]),
      turnVaults: () => Promise.resolve(registry.map((vault) => vault.id)),
      gatherContext: (draft: ContextDraft) => {
        drafts.push(draft);
        return Promise.resolve([]);
      },
      startTurn: (id: string, request: TurnRequest): TurnHandle => {
        const target = targets.find((one) => one.id === id)!;
        if (hold) {
          return { turnId: request.turnId, result: new Promise(() => undefined), cancel: () => void cancelled.push(request.turnId) } as unknown as TurnHandle;
        }
        return { turnId: request.turnId, result: target.send(request.text, {}).then((thread) => ({ detail: thread })), cancel: () => undefined } as unknown as TurnHandle;
      },
    },
  } as unknown as ConversationPanelApi;
  return {
    api,
    widget: () => widget!,
    revealed,
    sources,
    entries: () => entries,
    cancelled,
    drafts,
    vaultChanged: () => vaultListeners.forEach((listener) => listener()),
    holdTurns: () => {
      hold = true;
    },
    parts: { targets: () => targets, strips: () => strips, dictation: () => null, microphone: () => Promise.resolve('allowed' as const), dialog: { open: () => false, onChange: () => () => undefined }, partsOf: () => null, onChange: () => () => undefined },
    strips,
    select: (id: string, topic?: string, chat?: string | null) => selectListener(id, topic, chat),
    register: (target: ConversationTarget) => {
      targets = [...targets, target];
      targetListeners.forEach((listener) => listener());
    },
  };
}

function mount(w: ReturnType<typeof world>): { body: HTMLElement; title: HTMLElement; actions: HTMLElement } {
  const body = document.createElement('div');
  document.body.appendChild(body);
  const title = document.createElement('div');
  const actions = document.createElement('div');
  w.widget().headerTitle?.(title);
  w.widget().headerActions?.(actions);
  w.widget().mount(body);
  return { body, title, actions };
}

describe('the conversation host in the base (req-938)', () => {
  it('registers the panel under the Assistant\'s id, opens on the day the tickets plugin keeps, and names it in the head', async () => {
    const target = pia();
    const w = world([target]);
    const stop = activateConversationHost(w.api, w.parts);
    expect(w.widget().id).toBe(CONVERSATION_PANEL);
    const { title } = mount(w);
    await settle();
    expect(title.textContent).toBe(i18n.t('conversation.head.on_day'));
    expect(w.entries().some((entry) => JSON.stringify(entry).includes('Morning.'))).toBe(true);
    stop();
  });

  it('takes a target that registers later, and says so while there is none', async () => {
    const w = world([]);
    const stop = activateConversationHost(w.api, w.parts);
    const { body } = mount(w);
    expect(body.querySelector<HTMLElement>('.conversation-host-none')?.hidden).toBe(false);
    w.register(pia());
    await settle();
    expect(body.querySelector<HTMLElement>('.conversation-host-none')?.hidden).toBe(true);
    stop();
  });

  it('D-293: a vault change asks again about a stored draft: a deleted chat takes its draft with it', async () => {
    const storage = memoryStorage();
    storage.items.set(`${DRAFT_PREFIX}t.mc|s-1`, 'stored');
    let state: ConversationPrivacy = 'open';
    const w = world([pia()]);
    const stop = activateConversationHost(w.api, w.parts, { storage, privacyOf: async () => state });
    await settle();
    expect(storage.items.size).toBe(1);
    state = 'gone';
    w.vaultChanged();
    await settle();
    expect(storage.items.size).toBe(0);
    stop();
  });

  it('D-293: what he types while the chat is being read stands in the input when it is there, behind its draft', async () => {
    const storage = memoryStorage();
    storage.items.set(`${DRAFT_PREFIX}t.mc|s-1`, 'stored');
    const target = pia();
    const thread = await target.thread();
    let arrive: (thread: ConversationThread) => void = () => undefined;
    (target as { thread: unknown }).thread = () => new Promise((resolve) => (arrive = resolve));
    const w = world([target]);
    const stop = activateConversationHost(w.api, w.parts, { storage, privacyOf: async () => 'private' });
    const { body } = mount(w);
    const editor = view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
    editor.dispatch({ changes: { from: 0, insert: 'typed early' } });
    arrive(thread);
    await settle();
    expect(editor.state.doc.toString()).toBe('stored\n\ntyped early');
    expect(storage.items.size).toBe(0);
    stop();
  });

  it('D-293: a chat off screen that a phone turn made private loses its stored draft: the engine announces the session it wrote', async () => {
    const storage = memoryStorage();
    storage.items.set(`${DRAFT_PREFIX}t.mc|elsewhere.md`, 'stored');
    let state: ConversationPrivacy = 'open';
    const w = world([pia()]);
    const stop = activateConversationHost(w.api, w.parts, { storage, privacyOf: async () => state });
    await settle();
    state = 'private';
    w.vaultChanged();
    await settle();
    expect(storage.items.size).toBe(0);
    stop();
  });

  it('`conversations.select` turns to the chat asked for and shows the panel', async () => {
    const w = world([pia()]);
    const stop = activateConversationHost(w.api, w.parts);
    w.select('t.mc', 'T-0012');
    expect(w.revealed).toEqual([CONVERSATION_PANEL]);
    stop();
  });

  it("lists the target's commands in the `/` menu, none for another conversation", async () => {
    const w = world([pia()]);
    const stop = activateConversationHost(w.api, w.parts);
    const [source] = w.sources;
    expect((await source!.items('', { responderId: 't.mc', conversation: { id: null } })).map((item) => item.label)).toEqual(['Start a fresh session']);
    expect(await source!.items('', { responderId: 'assistant', conversation: { id: null } })).toEqual([]);
    stop();
  });

  it('sends the message as it was typed, through a turn of the base', async () => {
    const target = pia();
    const w = world([target]);
    const startTurn = vi.spyOn(w.api.conversations, 'startTurn');
    const stop = activateConversationHost(w.api, w.parts);
    const { body } = mount(w);
    await settle();
    const editor = view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
    editor.dispatch({ changes: { from: 0, insert: 'Plan the day' } });
    body.querySelector<HTMLButtonElement>('button.send')!.click();
    await settle();
    // No Vault chip (owner, 2026-12-20): the turn reaches every vault of the workspace in front, and nothing is gathered.
    expect(startTurn).toHaveBeenCalledWith('t.mc', expect.objectContaining({ text: 'Plan the day', conversation: { id: 's-1' }, vaults: ['notes', 'work'] }));
    expect(startTurn.mock.calls[0]![1].blocks).toBeUndefined();
    expect(w.drafts).toEqual([]);
    expect(target.sent).toEqual(['Plan the day']);
    expect(editor.state.doc.toString()).toBe('');
    stop();
  });

  it("review of req-944: Pia's composer shows no note chip and sends no note, until the owner rules on it", async () => {
    const target = pia();
    const w = world([target]);
    (w.api.documents as { focus: unknown }).focus = () => ({ path: 'days/today.md' });
    const stop = activateConversationHost(w.api, w.parts);
    const { body } = mount(w);
    await settle();
    expect(body.querySelector('.composer-chips .chip.note')).toBeNull();
    const editor = view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
    editor.dispatch({ changes: { from: 0, insert: 'About this' } });
    body.querySelector<HTMLButtonElement>('button.send')!.click();
    await settle();
    expect(w.drafts.every((draft) => !(draft.chips ?? []).includes('note'))).toBe(true);
    stop();
  });

  it('Stop ends the message under way', async () => {
    const w = world([pia()]);
    w.holdTurns();
    const stop = activateConversationHost(w.api, w.parts);
    const { body } = mount(w);
    await settle();
    const editor = view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
    editor.dispatch({ changes: { from: 0, insert: 'Long one' } });
    const button = body.querySelector<HTMLButtonElement>('button.send')!;
    button.click();
    await settle();
    expect(button.classList.contains('stop')).toBe(true);
    button.click();
    expect(w.cancelled).toHaveLength(1);
    stop();
  });

  it('has no Vault button in its tool row (owner, 2026-12-20)', async () => {
    const w = world([pia()]);
    const stop = activateConversationHost(w.api, w.parts);
    const { body } = mount(w);
    await settle();
    expect(body.querySelector('button.vault')).toBeNull();
    stop();
  });
});

/**
 * req-854, before req-945 moves the Assistant's chat onto this host: the panel stands as a tab of a document column
 * (`tabView`, its body kept and moved, never mounted twice) — named after the conversation on screen, and drawing on
 * when its head and body change hosts.
 */
describe('req-854: the conversation in a document column or tab', () => {
  it('stands as a tab named after the conversation on screen, and asks for a status tick only when that name changes', async () => {
    const w = world([pia()]);
    const ticks = vi.spyOn(w.api.ui, 'refreshStatus');
    const stop = activateConversationHost(w.api, w.parts);
    expect(w.widget().tabView).toBe(true);
    mount(w);
    await settle();
    expect(w.widget().tabTitle?.()).toBe('Pia');
    const before = ticks.mock.calls.length;
    w.register({ ...pia(), id: 't.other', label: 'Ben', dayTopic: undefined } as unknown as ConversationTarget);
    await settle();
    expect(ticks.mock.calls.length).toBe(before);
    w.select('t.other');
    await settle();
    expect(w.widget().tabTitle?.()).toBe('Ben');
    expect(ticks.mock.calls.length).toBeGreaterThan(before);
    stop();
  });

  it('moves between the dock and the tab as one body: its head goes to the new frame and the chat goes on drawing and sending', async () => {
    const target = pia();
    const w = world([target]);
    const stop = activateConversationHost(w.api, w.parts);
    const { body, title } = mount(w);
    await settle();
    // The tab's frame: the keeper moves the body, the frame asks for the head parts again.
    const tabTitle = document.createElement('div');
    const tabActions = document.createElement('div');
    const tab = document.createElement('div');
    document.body.appendChild(tab);
    w.widget().headerTitle?.(tabTitle);
    w.widget().headerActions?.(tabActions);
    tab.appendChild(body);
    expect(tabTitle.textContent).toBe(i18n.t('conversation.head.on_day'));
    expect(title.textContent).toBe('');
    const editor = view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
    editor.dispatch({ changes: { from: 0, insert: 'From the tab' } });
    body.querySelector<HTMLButtonElement>('button.send')!.click();
    await settle();
    expect(target.sent).toEqual(['From the tab']);
    expect(w.entries().some((entry) => JSON.stringify(entry).includes('From the tab'))).toBe(true);
    stop();
  });
});
