/**
 * The Assistant's chat as a conversation target of the base host (req-945 B2, SDK 1.174, ADR-0133): its chat
 * notes as threads, its running turn, its chat list and its buttons and cards, over the base's
 * conversation of this responder (`state.ts`, req-962). A message comes as the whole turn (`sendTurn`) and goes out on the responder `assistant`, so
 * main's parse and attachment gate judge every part of it. It draws nothing: the base host's panel does.
 */
import type { ConversationComposer, ConversationTarget, ConversationThread, ConversationThreadMeta, DreyPluginApi, TurnAttachment } from '../../../shared/plugin-api/renderer';
import { dayOfChat } from '../../../shared/conversation';
import { ASSISTANT_RESPONDER_ID, type ErrandStarted } from '../shared/ask.js';
import { withNamedSigns } from '../../../shared/architecture-change/hidden-signs';
import { chatMetas } from './chat-metas.js';
import { latestDocChat } from './doc-chat.js';
import { headOnDocumentKey } from './head-speaker.js';
import { Listeners } from './listeners.js';
import { boundTo, createModelThread, MODEL_CHAT, ModelChatActions } from './model-chat.js';
import type { ReportCards } from './report-card.js';
import type { AskOptions, AssistantState } from './state.js';
import { uid } from './uid.js';
import type { AwayRuns } from './away-runs.js';
import type { UnreadChats } from './unread-chats.js';
import { localToday, noteTitleOf, pathOfDocKey, type PanelWork } from './work.js';

export { MODEL_CHAT, chatMetas };

export interface ChatTarget {
  readonly target: ConversationTarget;
  /** Opens one of the chats in the panel. */
  open(path: string): void;
  /**
   * A new chat bound to `work`, shown in the panel — empty, or with the owner's first message sent at once (req-806).
   * A turn that runs is not interrupted: with an opening the chat waits for its end, without one nothing happens. An
   * opening that could not go out stands in the composer, and the answer is false. With `attachments` they
   * ride the opening instead of what is attached in the composer, it goes out now or not at all, and its words stay the
   * caller's.
   */
  startOn(work: PanelWork, opening?: string, attachments?: readonly TurnAttachment[]): Promise<boolean>;
  /**
   * The owner's message with `attachments` into the chat `path`, shown in the panel. False where it is not the open chat
   * any more or is answering: it goes nowhere else, and its words stay the caller's.
   */
  sendInto(path: string, words: string, attachments: readonly TurnAttachment[]): Promise<boolean>;
  /** A new chat about nothing yet, shown in the panel; false, and nothing happens, while a turn runs. */
  startFresh(): Promise<boolean>;
  /** The newest chat of a thing, by its key, or a new one that belongs to it. False: an answer is being written. */
  openThing(key: string): Promise<boolean>;
  /** The newest general chat of today, or a new one. False: an answer is being written in another chat. */
  openDay(): Promise<boolean>;
  /**
   * An errand he pressed in a note (ADR-0176), sent as his message: into a new chat on that note, or into the chat of the
   * errand before it. It waits for a turn that runs. The chat it stands in, or null when it did not go out; the thread
   * says why, and nothing goes into the composer, for the errand still stands in the note.
   */
  runErrand(errand: ErrandToRun): Promise<string | null>;
  /** Puts words into the composer: those that could not go out, or the beginning of a message. */
  giveBack(words: string): void;
  dispose(): void;
}

export interface ErrandToRun {
  readonly work: PanelWork;
  readonly words: string;
  readonly errand: ErrandStarted;
  readonly into: string | null;
}

export interface ChatTargetDeps {
  readonly api: DreyPluginApi;
  readonly state: AssistantState;
  readonly composer: ConversationComposer;
  readonly reports: Pick<ReportCards, 'save'>;
  readonly unread: Pick<UnreadChats, 'any' | 'has' | 'seen' | 'onChange'>;
  readonly away: Pick<AwayRuns, 'in' | 'onChange'>;
  /** Today, `YYYY-MM-DD`; absent = the clock's. */
  today?(): string;
}

const shownTitle = (title: string | null): string | null => (title === null ? null : withNamedSigns(title));

/** A message with attachments of its own: what waits in the composer stays there. */
const apart = (id: string | null, text: string, attachments: readonly TurnAttachment[]): AskOptions => ({ apart: true, turn: { turnId: uid(), conversation: { id }, text, attachments } });

class ModelChatTarget implements ChatTarget {
  readonly target: ConversationTarget;
  private readonly changed = new Listeners<[]>();
  private readonly words = new Listeners<[string, string?]>();
  private readonly adapter;
  private readonly actions: ModelChatActions;
  private readonly offs: (() => void)[];
  /** The first placement — today's newest chat, else an empty one (req-697); whatever is asked for next follows it. */
  private placing: Promise<void> | null = null;
  /** D-293: the first placement could not read the chats; until he begins or opens one, nobody knows which this is. */
  private unplaced = false;
  /** The chat the first placement led to, as it was then. */
  private placedAs: ConversationThread | null = null;
  /** Counts the chats begun and opened: an answer that comes after the next one still names its own chat. */
  private moves = 0;
  /** A new chat is asked for here, with the work it binds to (null: none), and that chat's start. */
  private next: { readonly work: PanelWork | null } | null = null;
  private started: Promise<void> = Promise.resolve();

  constructor(private readonly deps: ChatTargetDeps) {
    const { api, state } = deps;
    this.adapter = createModelThread(api, state, () => this.unplaced);
    this.actions = new ModelChatActions(api, state, (question, chat) => this.words.fire(question, chat), deps.reports);
    this.target = this.build();
    const changed = (): void => this.changed.fire();
    this.offs = [
      state.subscribe(changed),
      deps.away.onChange(changed),
      // req-844: the note became (or stopped being) a concept, or was opened or closed: the head follows.
      api.documents.onChange((event) => {
        if (event.type === 'docs-changed' || event.type === 'dirty-changed') {
          changed();
        }
      }),
    ];
  }

  open(path: string): void {
    this.deps.api.conversations.select(MODEL_CHAT, undefined, path);
  }

  async startOn(work: PanelWork, opening?: string, attachments?: readonly TurnAttachment[]): Promise<boolean> {
    const { state } = this.deps;
    if (state.asking()) {
      if (opening !== undefined && attachments === undefined) {
        await this.idle();
        return this.startOn(work, opening);
      }
      return false;
    }
    await this.startAnew(work);
    if (opening === undefined) {
      return true;
    }
    if (state.asking()) {
      // A turn began while the chat was placed: wait, as above.
      return attachments === undefined ? this.startOn(work, opening) : false;
    }
    const carried = attachments === undefined ? {} : apart(null, opening, attachments);
    if (state.work() !== work || state.activeChatPath() !== null || !(await state.ask(opening, carried))) {
      // Not its chat (another was opened, or the chats could not be read), or not taken: never sent elsewhere.
      if (attachments === undefined) {
        this.giveBack(opening);
      }
      return false;
    }
    return true;
  }

  async openThing(key: string): Promise<boolean> {
    const { state } = this.deps;
    await state.refreshChats();
    if (state.asking() && state.things.isOfChat(key)) {
      this.deps.api.conversations.select(MODEL_CHAT);
      return true;
    }
    if (state.asking() || state.chatsFailed()) {
      return false;
    }
    const latest = latestDocChat(state.chats().filter(({ about }) => about === key));
    if (latest === null) {
      return this.startOn({ kind: 'thing', key });
    }
    this.open(latest.path);
    return true;
  }

  async openDay(): Promise<boolean> {
    const { api, state, today } = this.deps;
    await state.refreshChats();
    const general = state.chats().filter(({ note, about }) => note === null && about === undefined);
    const here = state.activeChatPath();
    const work = state.work();
    const isBegun = here === null && (work === null || work.kind === 'day');
    if (state.asking()) {
      const isGeneral = isBegun || general.some(({ path }) => path === here);
      if (isGeneral) {
        api.conversations.select(MODEL_CHAT);
      }
      return isGeneral;
    }
    if (state.chatsFailed()) {
      return false;
    }
    const day = today?.() ?? localToday();
    const latest = latestDocChat(general.filter(({ path }) => dayOfChat(path) === day));
    if (latest !== null) {
      this.open(latest.path);
    } else if (isBegun) {
      api.conversations.select(MODEL_CHAT); // the empty chat on screen, with what he has written there
    } else {
      await this.startAnew(null);
    }
    return true;
  }

  async sendInto(path: string, words: string, attachments: readonly TurnAttachment[]): Promise<boolean> {
    const { api, state } = this.deps;
    if (state.asking() || state.activeChatPath() !== path) {
      return false;
    }
    api.conversations.select(MODEL_CHAT);
    return state.ask(words, apart(path, words, attachments));
  }

  async startFresh(): Promise<boolean> {
    if (this.deps.state.asking()) {
      return false;
    }
    await this.startAnew(null);
    return !this.deps.state.asking() && this.deps.state.activeChatPath() === null;
  }

  async runErrand({ work, words, errand, into }: ErrandToRun): Promise<string | null> {
    const { state } = this.deps;
    while (state.asking()) {
      await this.idle();
    }
    if (into !== null) {
      // The errands he started together stay together, whatever he opened meanwhile.
      if (state.activeChatPath() !== into) {
        await state.openChat(into);
      }
      if (state.asking() || state.activeChatPath() !== into) {
        return null;
      }
    } else {
      await this.startOn(work);
      if (state.asking() || state.work() !== work || state.activeChatPath() !== null) {
        return null;
      }
    }
    return (await state.ask(words, { errand })) ? state.activeChatPath() : null;
  }

  giveBack(words: string): void {
    this.words.fire(words);
  }

  dispose(): void {
    this.offs.forEach((off) => off());
  }

  private build(): ConversationTarget {
    const { api, state, composer, unread } = this.deps;
    const t = api.i18n.t.bind(api.i18n);
    const metas = async (): Promise<readonly ConversationThreadMeta[]> => {
      await state.refreshChats();
      if (state.chatsFailed()) {
        throw new Error(t('assistant.no_chats'));
      }
      const { things } = state;
      await things.named(state.chats().flatMap(({ about }) => about ?? []));
      return chatMetas(state.chats(), { document: state.openDocKey(), thing: things.inFront(), titleOf: (key) => shownTitle(things.titleOf(key)), unread: (chat) => unread.has(chat) });
    };
    return {
      id: MODEL_CHAT,
      get label() {
        return t('assistant.speaker.assistant');
      },
      icon: 'sparkles',
      responder: ASSISTANT_RESPONDER_ID,
      stops: true,
      placeholder: t('assistant.composer.placeholder'),
      composer,
      thread: () => this.thread(),
      send: async (text) => {
        await state.ask(text);
        return this.adapter.kept();
      },
      sendTurn: (turn, signal) => this.sendTurn(turn, signal),
      act: async (cardId, actionId, text) => {
        await this.actions.act(cardId, actionId, text);
        return this.adapter.kept();
      },
      actOnMessage: async (messageId, actionId) => {
        await this.actions.actMessage(messageId, actionId);
        return this.adapter.kept();
      },
      dismissNotice: () => {
        state.dismiss();
        return Promise.resolve(this.adapter.kept());
      },
      newThread: () => this.newThread(),
      needsAttention: () => unread.any(),
      seen: () => unread.seen(state.activeChatPath()),
      onAttentionChange: (listener) => unread.onChange(listener),
      history: metas,
      chats: metas,
      open: async (path) => {
        const move = ++this.moves;
        this.placing ??= Promise.resolve();
        await this.placing;
        if (move === this.moves) {
          await state.openChat(path);
        }
        return move === this.moves ? this.adapter.kept() : { id: path, title: '', messages: [] };
      },
      live: () => this.adapter.live(),
      running: () => (state.asking() ? { since: state.since(), stop: () => state.cancelRunning() } : this.deps.away.in(state.activeChatPath())),
      onThreadChange: (listener) => this.changed.add(listener),
      onWords: (listener) => this.words.add(listener),
      head: () => this.head(),
      tabTitle: () => state.chats().find((chat) => chat.path === state.activeChatPath())?.title ?? null,
    };
  }

  private async startAnew(work: PanelWork | null): Promise<void> {
    this.next = { work };
    this.deps.api.conversations.select(MODEL_CHAT, undefined, null);
    if (this.next !== null) {
      // No host took it (none is up yet): the chat is begun all the same, and shows once one draws it.
      this.next = null;
      this.started = this.begin(work);
    }
    await this.started;
  }

  /** The chat on screen; the first read places today's newest chat (req-697), unless one is open or under way. */
  private async thread(): Promise<ConversationThread> {
    const { state, today } = this.deps;
    const move = this.moves;
    const waits = this.placedAs === null;
    this.placing ??= state.activeChatPath() !== null || state.asking() ? Promise.resolve() : state.followWork({ kind: 'day', day: today?.() ?? localToday() }).then(() => this.placed());
    await this.placing;
    return waits && move !== this.moves && this.placedAs !== null ? this.placedAs : this.adapter.kept();
  }

  private placed(): void {
    this.unplaced = this.deps.state.chatsFailed();
    this.placedAs = this.adapter.kept();
  }

  private async newThread(): Promise<ConversationThread> {
    const work = this.next?.work ?? null;
    this.next = null;
    this.started = this.begin(work);
    const move = this.moves;
    await this.started;
    return move === this.moves ? this.adapter.kept() : { id: null, title: '', messages: [], ...boundTo(work) };
  }

  private async begin(work: PanelWork | null): Promise<void> {
    const move = ++this.moves;
    this.placing ??= Promise.resolve();
    await this.placing;
    if (move !== this.moves) {
      return; // he went on to another chat before this one was begun
    }
    this.unplaced = false;
    if (work === null) {
      this.deps.state.newChat();
    } else {
      await this.deps.state.followWork(work, null);
    }
  }

  /** The base host's turn: asked on the responder in main; not taken (failed, stopped) it rejects, the thread says why. */
  private async sendTurn(turn: Parameters<NonNullable<ConversationTarget['sendTurn']>>[0], signal: AbortSignal): Promise<ConversationThread> {
    const { api, state } = this.deps;
    const { id, newChat } = turn.conversation;
    if (id !== state.activeChatPath() || (id === null && newChat !== state.newChatToken())) {
      // Review of B2: the turn goes to the chat it names, never to the one opened since; the host says it and gives the words back.
      throw new Error(api.i18n.t('assistant.chat.not_open'));
    }
    const stop = (): void => state.cancelRunning();
    signal.addEventListener('abort', stop, { once: true });
    try {
      if (!(await state.ask(turn.text, { turn, signal }))) {
        throw new Error('the question was not sent');
      }
      return this.adapter.kept();
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  /** Who answers: Pia, on the document the chat is bound to (req-813); the architect on a concept (req-844). */
  private head(): string {
    const { api, state } = this.deps;
    const bound = state.chats().find((chat) => chat.path === state.activeChatPath())?.note ?? null;
    return bound === null
      ? api.i18n.t('assistant.speaker.assistant')
      : api.i18n.t(headOnDocumentKey(bound, api.documents.list()), { name: noteTitleOf(pathOfDocKey(bound)) });
  }

  /** Resolves once no turn runs. */
  private idle(): Promise<void> {
    const { state } = this.deps;
    return new Promise((resolve) => {
      const off = state.subscribe(() => {
        if (!state.asking()) {
          off();
          resolve();
        }
      });
    });
  }
}

export function createChatTarget(deps: ChatTargetDeps): ChatTarget {
  return new ModelChatTarget(deps);
}
