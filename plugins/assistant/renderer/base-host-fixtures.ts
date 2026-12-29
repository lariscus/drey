/* eslint-disable @typescript-eslint/no-restricted-imports -- this spec's world stands in for the app: it hands the plugin the base's real services and host, as the plugin host does at runtime */
/**
 * req-945 B2: the real Assistant plugin and the real base host over one fake app — the turn service, the composer's
 * chips and the guests' parts are the app's own; main is a chat-note folder that records the turns it is sent.
 */
import * as autocomplete from '@codemirror/autocomplete';
import * as state from '@codemirror/state';
import * as view from '@codemirror/view';
import assistant from './index';
import assistantStrings from '../strings.en.json';
import { parseChatNote } from '../shared/chat-note';
import { elementNoteText } from '../../../shared/element-note-text';
import { holdsShown } from '../../../shared/conversation';
import { i18n } from '../../../shared/i18n';
import { markdownTree } from '../../../shared/markdown/tree';
import type {
  ComposerContext,
  ContextDraft,
  ConversationRef,
  ConversationTarget,
  ConversationTargetProvider,
  DreyPluginApi,
  ElementNoteReceiver,
  ModelConversationSpec,
  MetaBarMenu,
  PluginCommand,
  PluginWidgetContrib,
  SkillView,
  SlashSource,
  TranscriptEntry,
  TurnRequest,
  TurnResult,
} from '../../../shared/plugin-api/renderer';
import { ABILITY_IPC, type TabRef, type ThingRef } from '../shared/ability-card';
import { AWAY_IPC } from '../shared/away';
import { NEWS_IPC } from '../shared/news';
import { ComposerChipsService } from '../../../src/app/conversation/composer-chips.service';
import { ConversationPartsService } from '../../../src/app/conversation/conversation-parts.service';
import { ModelConversations, type ModelConversationsDeps } from '../../../src/app/conversation/model/model-conversations';
import { ConversationTurnsService } from '../../../src/app/conversation/conversation-turns.service';
import type { ConversationPanelApi } from '../../../src/app/conversation/panel-api';
import { activateConversationHost } from '../../../src/app/conversation/host/conversation-host';

export const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
};

export interface OpenDoc {
  readonly kind: string;
  readonly path: string;
  readonly vaultId: string | null;
  readonly name: string;
  readonly buffer: string;
  readonly saved: string;
  readonly dirty: boolean;
  readonly selection: { readonly text: string } | null;
}

export const doc = (path: string, more: Partial<OpenDoc> = {}): OpenDoc => ({ kind: 'text', path, vaultId: 'v1', name: path, buffer: 'Body.', saved: 'Body.', dirty: false, selection: null, ...more });

/** A chat note as main writes it. */
export const chatNote = (title: string, updated: string, note: string | null = null): string =>
  `---\nkind: chat\ntitle: ${title}\nupdated: ${updated}\n${note === null ? '' : `note: ${note}\n`}---\n\n## User\n\nQ of ${title}\n\n## Assistant\n\nA of ${title}\n`;

interface Started {
  readonly responderId: string;
  readonly turn: TurnRequest;
  /** Main's answer: written into the chat note (`meta`: what his turn keeps beside its words), then the turn ends. */
  answer(text?: string, meta?: Readonly<Record<string, unknown>>): Promise<void>;
  fail(error: string): Promise<void>;
}

/** Main: the chat notes and the turns on the responder; a Stop ends the turn as cancelled. */
function fakeMain(notes: Map<string, string>) {
  const started: Started[] = [];
  const cancelled: string[] = [];
  const ends = new Map<string, (result: TurnResult) => void>();
  let made = 0;
  const land = (turn: TurnRequest, text: string, meta?: Readonly<Record<string, unknown>>): TurnResult => {
    const chatPath = turn.conversation.id ?? `chats/new-${++made}.md`;
    notes.set(chatPath, `${notes.get(chatPath) ?? `---\nkind: chat\ntitle: ${turn.text}\nupdated: 2026-12-15T12:00:00.000Z\n---\n`}\n## User\n${meta === undefined ? '' : `<!-- drey: ${JSON.stringify(meta)} -->\n`}\n${turn.text}\n\n## Assistant\n\n${text}\n`);
    return { text, conversationId: chatPath, detail: { chatPath, outcome: { kind: 'answer', text } } };
  };
  const backend = {
    conversationTurn: (responderId: string, turn: TurnRequest) =>
      new Promise<TurnResult>((resolve) => {
        ends.set(turn.turnId, resolve);
        started.push({
          responderId,
          // What crosses the process boundary is plain data.
          turn: JSON.parse(JSON.stringify(turn)) as TurnRequest,
          answer: (text = 'Answer.', meta) => (resolve(land(turn, text, meta)), settle()),
          fail: (error) => (resolve({ text: '', error }), settle()),
        });
      }),
    conversationCancel: (turnId: string) => {
      cancelled.push(turnId);
      ends.get(turnId)?.({ text: '', cancelled: true });
      return Promise.resolve(true);
    },
    conversationAdmit: () => Promise.resolve({ admitted: [], refused: [] }),
    onConversationSink: () => () => undefined,
  };
  return { backend, started, cancelled };
}

const VAULTS = [
  { id: 'v1', name: 'Notes', active: true },
  { id: 'v2', name: 'Work', active: false },
];

export interface WorldOptions {
  /** The owner's skills, as the `/` menu lists them. */
  readonly skills?: readonly SkillView[];
  /** The chats cannot be read, from the start on. */
  readonly unreadable?: boolean;
  readonly notes?: Readonly<Record<string, string>>;
  /** Pia's target, registered before the Assistant as the tickets plugin's is. */
  readonly others?: readonly ConversationTarget[];
  readonly open?: readonly OpenDoc[];
  /** Somebody takes plain orders (the crew is set up). */
  readonly crew?: boolean;
  /** What the plugin with the crew says of work done in its own places; absent = no such plugin. */
  readonly workAnswer?: string;
  /** The things of an ability: by the tab that shows each, its id and its title; without a title it is gone. */
  readonly things?: Readonly<Record<string, { readonly id: string; readonly title?: string }>>;
  /** The chats main counts as not seen. */
  readonly unread?: readonly string[];
  /** The open notes lie in a folder with text from others. */
  readonly foreign?: boolean;
  /** What the app draws a thread with, for a spec that reads the nodes; absent, only the entries are kept. */
  readonly drawn?: (told: (entries: readonly TranscriptEntry[]) => void) => DrawnParts;
}

export interface DrawnParts {
  readonly ui: Partial<DreyPluginApi['ui']>;
  conversations(pluginId: string): Partial<DreyPluginApi['conversations']>;
}

export function assistantWorld(options: WorldOptions = {}) {
  i18n.registerCatalog('assistant', assistantStrings);
  const notes = new Map(Object.entries(options.notes ?? {}));
  const main = fakeMain(notes);
  const turns = new ConversationTurnsService();
  turns.useBackend(main.backend);
  const parts = new ConversationPartsService();
  const chips = new ComposerChipsService();
  const menuOf: ConversationRef[] = [];
  let docs: readonly OpenDoc[] = options.open ?? [];
  turns.useLiveDocuments((path, vaultId) => {
    const open = docs.find((one) => one.path === path && (vaultId === undefined || one.vaultId === vaultId));
    return open === undefined ? null : { buffer: open.buffer, dirty: open.dirty, unsaved: open.saved === '' && open.dirty };
  });
  const docListeners = new Set<(event: { type: string }) => void>();
  const providers: ConversationTargetProvider[] = [{ targets: () => options.others ?? [], onChange: () => () => undefined }];
  const targets = (): readonly ConversationTarget[] => providers.flatMap((provider) => provider.targets());
  const targetListeners = new Set<() => void>();
  const selectListeners = new Set<(id: string, topic?: string, chat?: string | null) => void>();
  const commands = new Map<string, PluginCommand>();
  const revealed: string[] = [];
  const slashSources: SlashSource[] = [];
  const drafts: ContextDraft[] = [];
  let widget: PluginWidgetContrib | null = null;
  let entries: readonly TranscriptEntry[] = [];
  const drawn = options.drawn?.((next) => (entries = next));
  const off = (): void => undefined;
  /** What the plugin host takes away when the Assistant is switched off. */
  const gone: (() => void)[] = [];
  /** Held: the turn's vaults are still being read, so a send stays in its preparing. */
  let held: Promise<void> | null = null;
  /** Held: the chat notes are still being read or rewound. */
  let heldNotes: Promise<void> | null = null;
  let heldPlaces: Promise<void> | null = null;
  let heldFiles: Promise<void> | null = null;
  let unreadable = options.unreadable === true;

  const chats: ModelConversationsDeps['chats'] = {
    list: () => unreadable ? Promise.reject(new Error('gone')) : Promise.resolve([...notes].map(([id, text]) => ({ id, title: parseChatNote(text).frontmatter.title ?? id, updated: parseChatNote(text).frontmatter.updated, ...(parseChatNote(text).frontmatter.note === null ? {} : { document: parseChatNote(text).frontmatter.note! }), ...(parseChatNote(text).frontmatter.about === undefined ? {} : { about: parseChatNote(text).frontmatter.about! }) }))),
    read: (id: string) => (heldNotes ?? Promise.resolve()).then(() => ({ ...parseChatNote(notes.get(id) ?? ''), meta: { id, title: id, updated: null } })),
    // As main cuts since D-313: only while the note from `turnIndex` on is still what was shown.
    truncate: async (id: string, turnIndex: number, shown: readonly string[]) => {
      await (heldNotes ?? Promise.resolve());
      const text = notes.get(id) ?? '';
      const turns = parseChatNote(text).turns;
      if (!holdsShown(turns, turnIndex, shown)) {
        return 'moved' as const;
      }
      notes.set(id, text.slice(0, turns[turnIndex]!.start));
      return 'cut' as const;
    },
    annotations: () => Promise.resolve(null),
  };
  const models = new ModelConversations({ chats, turns, llmEnabled: () => true, t: i18n.t.bind(i18n) });

  /** What the plugin wrote into the vault itself. */
  const files = new Map<string, string>();
  const noteReceivers: ElementNoteReceiver[] = [];
  /** The menus in the notes' heads, and what the dialogs asked. */
  const menus = new Map<string, MetaBarMenu>();
  const confirmed: string[] = [];
  const toasts: string[] = [];
  const unread = new Set(options.unread ?? []);
  const told: (readonly [string, unknown])[] = [];
  const pushes: { readonly channel: string; readonly listener: (data: unknown) => void }[] = [];
  const apiOf = (pluginId: string): ConversationPanelApi => {
    const api = {
      i18n,
      editor: { cm: { view, state, autocomplete }, setMetaBarItem: off, setMetaBarMenu: (vaultId: string, path: string, menu: MetaBarMenu | null) => void (menu === null ? menus.delete(`${vaultId}::${path}`) : menus.set(`${vaultId}::${path}`, menu)), registerExtension: () => off, markdownTree, takesOrders: () => options.crew === true, workAnswer: () => options.workAnswer ?? null, workPlugin: () => (options.crew === true || options.workAnswer !== undefined ? 'orders' : null) },
      dictation: { available: false, start: () => Promise.resolve({ ok: true }) },
      links: { onChange: () => off },
      documents: {
        active: () => docs[0] ?? null,
        focus: () => docs[0] ?? null,
        list: () => docs,
        get: (path: string) => docs.find((one) => one.path === path) ?? null,
        onChange: (listener: (event: { type: string }) => void) => (docListeners.add(listener), () => docListeners.delete(listener)),
        open: () => Promise.resolve(),
      },
      vault: { listVaults: () => Promise.resolve(VAULTS), listFiles: () => Promise.resolve([{ name: 'plan.md', relativePath: 'notes/plan.md', type: 'file' }, ...[...files.keys()].map((path) => ({ name: path.slice(path.lastIndexOf('/') + 1), relativePath: path, type: 'file' }))]), onChanged: () => off, readFile: (path: string) => (heldFiles ?? Promise.resolve()).then(() => ({ content: files.get(path) ?? 'From disk.' })), writeFile: (path: string, text: string) => Promise.resolve(void files.set(path, text)), saveAsset: () => Promise.resolve('chats/attachments/shot.png') },
      appConfig: { get: () => Promise.resolve({ templates: { promptsDir: 'prompts' }, tools: {}, assistant: { name: '' } }) },
      llm: { enabled: () => true, onCapabilitiesChanged: () => off, cancelTask: () => Promise.resolve(true), listModels: () => Promise.resolve([]) },
      settings: { get: () => Promise.resolve(false), set: () => Promise.resolve() },
      backend: { on: (channel: string, listener: (data: unknown) => void) => (pushes.push({ channel, listener }), off), invoke: async (channel: string, payload: unknown) => {
        const things = options.things ?? {};
        if (channel === NEWS_IPC.unread) {
          return [...unread];
        }
        if (channel === NEWS_IPC.seen || channel === NEWS_IPC.typing || channel === NEWS_IPC.cut) {
          told.push([channel, payload]);
          unread.delete(payload as string);
        }
        if (channel === AWAY_IPC.stop) {
          told.push([channel, payload]);
        }
        if (channel === ABILITY_IPC.ofTab) {
          const thing = things[(payload as TabRef).key];
          return thing === undefined ? null : { ability: 'demo', id: thing.id };
        }
        if (channel === ABILITY_IPC.thing) {
          const title = Object.values(things).find(({ id }) => id === (payload as ThingRef).id)?.title;
          return title === undefined ? null : { title };
        }
        return channel === 'chat:errandPlace' ? (heldPlaces ?? Promise.resolve()).then(() => ({ foreign: options.foreign === true })) : null;
      } },
      comments: { registerReviser: () => off, registerReviewProfiles: () => off, suggest: () => Promise.resolve({ places: 0, refused: null }), onChange: () => off },
      commands: { register: (command: PluginCommand) => (commands.set(command.id, command), off), run: () => Promise.resolve() },
      ui: {
        registerWidget: (contrib: PluginWidgetContrib) => ((widget = contrib), off),
        registerMetaBarItem: () => ({ update: off, dispose: off }),
        registerDefaultPromptSource: () => off,
        revealWidget: (id: string) => revealed.push(id),
        refreshStatus: off,
        toast: ({ text }: { text: string }) => void toasts.push(text),
        confirm: ({ message }: { message: string }) => (confirmed.push(message), Promise.resolve(true)),
        viewProposals: { facts: () => ({}) },
        state: (spec: { kind: string; text: string }) => Object.assign(document.createElement('p'), { className: `is-${spec.kind}`, textContent: spec.text }),
        createTranscript: () => ({ element: document.createElement('div'), update: (next: readonly TranscriptEntry[]) => (entries = next), scrollToEnd: off, dispose: off }),
        ...drawn?.ui,
      },
      conversations: {
        registerTargets: (provider: ConversationTargetProvider) => {
          providers.push(provider);
          targetListeners.forEach((listener) => listener());
          gone.push(() => {
            providers.splice(providers.indexOf(provider), 1);
            targetListeners.forEach((listener) => listener());
          });
          return off;
        },
        targets,
        onTargetsChange: (listener: () => void) => (targetListeners.add(listener), () => targetListeners.delete(listener)),
        select: (id: string, topic?: string, chat?: string | null) => selectListeners.forEach((listener) => listener(id, topic, chat)),
        onSelect: (listener: (id: string, topic?: string, chat?: string | null) => void) => (selectListeners.add(listener), () => selectListeners.delete(listener)),
        registerStrip: (strip: Parameters<ConversationPartsService['registerStrip']>[0]) => parts.registerStrip(strip),
        registerComposerParts: (provider: Parameters<ConversationPartsService['registerParts']>[0]) => parts.registerParts(provider),
        registerResponder: (responder: Parameters<ConversationTurnsService['register']>[0]) => turns.register(responder),
        startTurn: (id: string, turn: TurnRequest, sink = {}) => turns.start(id, turn, sink, { targets: targets() }),
        models: (_responder: string, conversation: ConversationRef) => (menuOf.push(conversation), Promise.resolve(null)),
        registerContext: () => off,
        gatherContext: (draft: ContextDraft) => (drafts.push(draft), Promise.resolve([])),
        registerCardRenderer: () => off,
        cardRenderer: () => null,
        onCardRenderers: () => off,
        ...drawn?.conversations(pluginId),
        registerSlashSource: (source: SlashSource) => (slashSources.push(source), off),
        slash: () => Promise.resolve([]),
        turnVaults: () => (held ?? Promise.resolve()).then(() => VAULTS.map((vault) => vault.id)),
        registerComposerChip: (one: Parameters<ComposerChipsService['registerChip']>[1]) => chips.registerChip(pluginId, one),
        composerChips: (context: ComposerContext) => chips.chipsFor(context),
        onComposerChips: (listener: () => void) => chips.onChange(listener),
        registerMentionSource: (source: Parameters<ComposerChipsService['registerMentionSource']>[1]) => chips.registerMentionSource(pluginId, source),
        mentions: (query: string, context: ComposerContext) => chips.mentions(query, context),
        openModelConversation: (spec: ModelConversationSpec) => {
          const conversation = models.open(pluginId, spec);
          gone.push(() => conversation.dispose());
          return conversation;
        },
      },
      skills: { list: () => Promise.resolve(options.skills ?? []) },
      elementNotes: { registerReceiver: (one: ElementNoteReceiver) => (noteReceivers.push(one), off), receivers: () => [], onReceiversChange: () => off, send: () => Promise.resolve({ taken: false, reason: '' }), asText: elementNoteText },
    } as unknown as ConversationPanelApi;
    return api;
  };

  void assistant.activate(apiOf('assistant'));
  const stopHost = activateConversationHost(apiOf('conversation'), { strips: () => parts.strips(), dictation: () => null, microphone: () => Promise.resolve('allowed'), dialog: { open: () => false, onChange: () => () => undefined }, partsOf: (target) => parts.partsOf(target), onChange: (listener) => parts.onChange(listener), targets });
  const body = document.createElement('div');
  const title = document.createElement('div');
  const actions = document.createElement('div');
  document.body.append(title, actions, body);
  const mount = (): void => {
    widget!.headerTitle?.(title);
    widget!.headerActions?.(actions);
    widget!.mount(body);
  };
  const editor = (): view.EditorView => view.EditorView.findFromDOM(body.querySelector<HTMLElement>('.cm-editor')!)!;
  const type = (text: string): void => editor().dispatch({ changes: { from: 0, to: editor().state.doc.length, insert: text } });
  return {
    /** The chats the model button asked its menu for. */
    menuOf,
    body,
    title,
    actions,
    mount,
    type,
    typed: () => editor().state.doc.toString(),
    button: () => body.querySelector<HTMLButtonElement>('button.send')!,
    ask: async (text: string) => {
      type(text);
      body.querySelector<HTMLButtonElement>('button.send')!.click();
      await settle();
    },
    chips: () => [...body.querySelectorAll('.composer-chips > .chip')].map((node) => node.className),
    shows: (text: string) => JSON.stringify(entries).includes(text),
    tabTitle: () => widget!.tabTitle?.() ?? null,
    run: async (id: string, payload: unknown) => {
      void commands.get(id)!.run(payload);
      await settle();
    },
    open: async (next: readonly OpenDoc[]) => {
      docs = next;
      docListeners.forEach((listener) => listener({ type: 'focus-changed' }));
      docListeners.forEach((listener) => listener({ type: 'docs-changed' }));
      await settle();
    },
    /** Holds every send in its preparing until the returned function is called. */
    hold: () => {
      let release = off;
      held = new Promise((resolve) => (release = resolve));
      return async () => {
        held = null;
        release();
        await settle();
      };
    },
    holdNotes: () => {
      let release = off;
      heldNotes = new Promise((resolve) => (release = resolve));
      return async () => {
        heldNotes = null;
        release();
        await settle();
      };
    },
    /** Holds what main says of a note's folder, which every errand asks for first. */
    holdPlaces: () => {
      let release = off;
      heldPlaces = new Promise((resolve) => (release = resolve));
      return async () => {
        heldPlaces = null;
        release();
        await settle();
      };
    },
    /** Holds the reading of attached files. */
    holdFiles: () => {
      let release = off;
      heldFiles = new Promise((resolve) => (release = resolve));
      return async () => {
        heldFiles = null;
        release();
        await settle();
      };
    },
    attach: (path: string) => targets().find(({ id }) => id === 'assistant.chat')!.composer!.attach({ kind: 'file', path }),
    breakChatList: () => (unreadable = true),
    select: async (chat: string | null) => {
      selectListeners.forEach((listener) => listener('assistant.chat', undefined, chat));
      await settle();
    },
    /** Another plugin's conversation is led to (`conversations.select`). */
    lead: async (target: string) => {
      selectListeners.forEach((listener) => listener(target));
      await settle();
    },
    startTurn: (turn: TurnRequest) => turns.start('assistant.chat', turn, {}, { targets: targets() }).result,
    /** The Assistant switched off while the app runs (`PluginHostService.stop`). */
    disable: async () => {
      void assistant.deactivate?.();
      gone.forEach((one) => one());
      await settle();
    },
    /** What main pushes to the window. */
    push: async (channel: string, data?: unknown) => {
      pushes.filter((one) => one.channel === channel).forEach(({ listener }) => listener(data));
      await settle();
    },
    toasts,
    unread,
    /** What main heard of unread chats and of his typing. */
    told,
    attention: () => widget!.attention?.() ?? false,
    notes,
    menus,
    slashSources,
    confirmed,
    revealed,
    /** What a message to a target was gathered from. */
    drafts,
    entries: () => entries,
    noteReceivers,
    files,
    targets,
    started: main.started,
    cancelled: main.cancelled,
    stop: () => {
      stopHost();
      void assistant.deactivate?.();
    },
  };
}
