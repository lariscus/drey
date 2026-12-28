/**
 * The Assistant's half of its chat (req-962, ADR-0133). The conversation — which chat is open, its note, the
 * running turn, Stop, the restart — is the base's (`ModelConversation`, `api.conversations.openModelConversation`);
 * this keeps what is the Assistant's own: what rides a message (`message-parts.ts`, the shared chips), how that
 * becomes a turn and what its result means (`ask-preparer.ts`). Its ports are injected; no DOM.
 */
import { liveCards } from './page-card.js';
import type { AskRequest, AssistantOutcome, ErrandStarted } from '../shared/ask';
import type { ChatAnswerMeta } from '../shared/chat-question.js';
import type { CommentSuggestResult, ConversationMessage, ModelChatPlace, ModelConversation, ModelConversationSpec, ModelTurnParts, TurnRequest } from '../../../shared/plugin-api/renderer';
import type { FileReader } from './ask-parts.js';
import { AskPreparer } from './ask-preparer.js';
import type { ChatSummary } from '../shared/chat-note.js';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import type { RefusedAttachment } from '../../../shared/conversation';
import { isAutoSavePath } from '../../../shared/structural-folders';
import type { EffortPicks } from './effort-picks.js';
import type { ProfilePicks } from './profile-picks.js';
import { MessageParts, type NoteDoc } from './message-parts.js';
import { SkillChips } from './skill-chips.js';
import type { AssistantShared, VaultEntry, WebSetup } from './assistant-shared.js';
import { ThingMarks, type ThingPorts } from './thing-marks.js';
import type { NewsTold } from '../shared/news.js';
import { docKeyOf, type PanelWork } from './work.js';

/** What a turn of the Assistant hands back beside the base's fields (`TurnResult.detail`, the engine's result). */
export interface AssistantTurnDetail {
  readonly outcome: AssistantOutcome;
}

/** Everything the state needs from the host API; injected for testability. */
export interface AssistantPorts extends FileReader {
  /** The base's conversation for the Assistant's responder. */
  openConversation(spec: Omit<ModelConversationSpec, 'responder'>): ModelConversation;
  /** The ask as the parts of a turn: the base's fields and the Assistant's own blocks; `notice` says once what went without. */
  turnParts(request: AskRequest): Promise<{ readonly parts: ModelTurnParts; readonly notice?: string }>;
  /** The Assistant's own cards of an answer (`turn-cards.ts`). */
  readonly turnCards: NonNullable<ModelConversationSpec['cards']>;
  /** Native file dialog; each pick is staged into the vault and returned as a chip path. `skipped`: neither text nor image. */
  attachExternal(referenceNote: string): Promise<{ staged: { path: string; kind: 'file' | 'image' }[]; skipped: string[] }>;
  /** Milestone 857's later change: what main left out of a message, in the catalog's words. */
  describeRefused?(refused: readonly RefusedAttachment[]): string;
  /**
   * req-585: the note a message carries is the panel's note, not the tab in focus: a held chat (a draft, a running
   * turn) keeps its note while the owner looks elsewhere.
   */
  readonly noteDoc: NoteDoc;
  /** The things of the abilities, as main reads them. */
  readonly things: ThingPorts;
  /** The Assistant's sentences about the skills of a message and the thing of a chat. */
  readonly words: { tryEnded(name: string): string; thingGone(): string };
  /**
   * A proposed new text for a note becomes a change in its comments (req-404, req-830: one change with its places and,
   * when given, `why` as its reason): nothing is written into the note. Resolves to how many places were written and,
   * when the store refused the change, why (D-284). `vaultId`: the note's own vault, whatever tab is in front by now;
   * `null` only for a note the message named no vault for.
   */
  suggestChange(request: { vaultId: string | null; path: string; after: string; why?: string }): Promise<CommentSuggestResult>;
  /** The effort level picked for a chat and not sent yet. */
  readonly effort?: EffortPicks;
  /** The profile and the model of each chat, as its composer shows them. */
  readonly profiles?: ProfilePicks;
  /** Whether Settings has anything switched on that leaves the machine (live); the Web chip shows only then. */
  externalTools(): Promise<WebSetup>;
  /** The registered vaults of the workspace in front. */
  listVaults(): Promise<readonly VaultEntry[]>;
}

export interface AskOptions {
  readonly selection?: string;
  readonly answers?: readonly ChatAnswerMeta[];
  /** The last question once more while its answer stays (`AskRequest.again`). */
  readonly again?: true;
  /** On from an answer whose tool rounds were used up (`AskRequest.goOn`). */
  readonly goOn?: true;
  /** What of it he typed himself, for a question that is asked once more (`AskRequest.typed`). */
  readonly typed?: true | string;
  /** Not written in the composer: the skills and the selection that wait there are no part of it. */
  readonly apart?: true;
  /** The errand of a note this question starts (ADR-0176). */
  readonly errand?: ErrandStarted;
  /** req-945 B2 (SDK 1.174): the turn the base host handed over; its parts ride instead of the state's chips. */
  readonly turn?: TurnRequest;
  readonly signal?: AbortSignal;
}

/**
 * One conversation of the Assistant (req-854): the base's, in the plugin's words, and what its next message carries
 * (`parts`). `shared` is the plugin's store: the Vault and the Web chip, the vault registry.
 */
export class AssistantState {
  readonly parts: MessageParts;
  readonly things: ThingMarks;
  private readonly conversation: ModelConversation;
  private readonly preparer: AskPreparer;
  private readonly listeners = new Set<() => void>();
  /** The question that was taken out of the chat last, and what of it he typed. */
  private taken: { readonly question: string; readonly typed?: true | string } | null = null;
  private readonly offs: (() => void)[];
  private bound: PanelWork | null = null;
  /** The thing whose absence he took note of, until he opens a chat again. */
  private goneSaid: string | null = null;
  private draft = '';
  /** What main wrote into the open chat while a message of this window ran. */
  private missed: NewsTold | null = null;
  /** The errands started in this window, by the chat and the message each stands in: a Retry starts the errand again. */
  private readonly errands = new Map<string, { readonly errand: ErrandStarted; readonly words: string }>();

  constructor(
    private readonly ports: AssistantPorts,
    private readonly shared: AssistantShared,
  ) {
    const notify = (): void => this.notify();
    const chat = (): { id: string | null; newChat?: string } => {
      const newChat = this.newChatToken();
      return { id: this.activeChatPath(), ...(newChat === null ? {} : { newChat }) };
    };
    this.parts = new MessageParts(ports.noteDoc, notify, new SkillChips(chat, notify), (path) => this.things.standsFor(path));
    this.things = new ThingMarks(ports.things, () => this.openThing(), notify);
    this.preparer = new AskPreparer({ ports, shared, parts: this.parts, things: this.things, chat: () => this.activeChatPath(), newChat: () => this.newChatToken() });
    this.conversation = ports.openConversation({
      prepare: (ask) => this.preparer.prepare(ask),
      landed: (result) => this.preparer.landed(result),
      cards: ports.turnCards,
      liveCards,
    });
    this.offs = [shared.subscribe(notify), this.conversation.subscribe(notify)];
  }

  /** req-854: this conversation's id. */
  id(): string {
    return this.conversation.id;
  }

  chats(): readonly ChatSummary[] {
    return this.conversation.chats().map((chat) => ({ path: chat.id, title: chat.title, updated: chat.updated, note: chat.document ?? null, ...(chat.about === undefined ? {} : { about: chat.about }) }));
  }

  chatsFailed(): boolean {
    return this.conversation.chatsFailed();
  }

  refreshChats(): Promise<void> {
    return this.conversation.refreshChats();
  }

  /** req-697: what a NEW chat binds to — a note after *new chat on the open note*, the day or null (general) otherwise. */
  work(): PanelWork | null {
    return this.bound;
  }

  /** req-697: the open document's doc key (`<vault>::<path>`), the `note:` of its chats; null without a text document. */
  openDocKey(): string | null {
    const path = this.parts.notePath();
    return path === null ? null : docKeyOf(this.ports.noteDoc(path)?.vaultId ?? null, path);
  }

  /** req-697: the chats bound to the open document, newest first — what the door counts. */
  docChats(): readonly ChatSummary[] {
    const key = this.openDocKey();
    return key === null ? [] : this.chats().filter((one) => one.note === key);
  }

  /** The key of the thing the open chat belongs to, or a new one would. */
  private openThing(): string | null {
    const path = this.activeChatPath();
    return path === null ? (this.bound?.kind === 'thing' ? this.bound.key : null) : (this.conversation.chats().find(({ id }) => id === path)?.about ?? null);
  }

  /** The open chat's path, or null when the next ask starts a NEW chat. */
  activeChatPath(): string | null {
    return this.conversation.chat();
  }

  newChatToken(): string | null {
    return this.conversation.newChatToken();
  }

  /** The open chat's turns, and the running one, as the host draws them. */
  messages(): readonly ConversationMessage[] {
    return this.conversation.messages();
  }

  live(): readonly ConversationMessage[] {
    return this.conversation.live();
  }

  asking(): boolean {
    return this.conversation.asking();
  }

  /** When the running turn started (ms), or null. */
  since(): number | null {
    return this.conversation.since();
  }

  error(): string | null {
    return this.conversation.error();
  }

  notice(): string | null {
    return this.conversation.notice() ?? (this.gone() === null ? null : this.ports.words.thingGone());
  }

  /** What the open chat is about, while it cannot be found and he did not take the line about it away. */
  private gone(): string | null {
    const missing = this.things.missing();
    return missing === this.goneSaid ? null : missing;
  }

  dismiss(): void {
    if (this.conversation.notice() === null) {
      this.goneSaid = this.gone();
    }
    this.conversation.say({});
  }

  /** What he has in the message field. */
  drafting(text: string): void {
    this.draft = text;
  }

  /** Main wrote into a chat by itself: shown where that chat is open, or where he sits before an empty one of the day. */
  async wrote({ chat, day }: NewsTold): Promise<void> {
    const open = this.activeChatPath();
    if (this.asking()) {
      // What came in from elsewhere while his own message runs is read when it ends.
      this.missed = open === chat ? { chat, day } : this.missed;
      return;
    }
    if (open !== chat && !(day && open === null && this.bound?.kind === 'day' && this.draft === '')) {
      return;
    }
    const [notice, error] = [this.conversation.notice(), this.conversation.error()];
    await this.conversation.open(chat);
    if (open === chat) {
      this.conversation.say({ ...(notice === null ? {} : { notice }), ...(error === null ? {} : { error }) });
    }
  }

  /** One quiet line below the thread. */
  say(notice: string): void {
    this.conversation.say({ notice });
  }

  /** Says which attachments did not go with the message, and why (the notice line). */
  noteRefused(refused: readonly RefusedAttachment[]): void {
    if (refused.length > 0 && this.ports.describeRefused !== undefined) {
      this.conversation.say({ notice: this.ports.describeRefused(refused) });
    }
  }

  /**
   * req-585, req-697: places the chat on a work, a note or a thing (its chats; a new one binds to it) or the day, opening
   * its newest chat or a new one; `chat` opens that chat instead, `null` a new one. Skipped while a turn runs.
   */
  async followWork(work: PanelWork, chat?: string | null): Promise<void> {
    if (!this.asking()) {
      this.bound = work;
      this.openedAnew();
      await this.conversation.place(placeOf(work), chat);
      this.sayEndedTry();
    }
  }

  private openedAnew(): void {
    this.things.anew();
    this.goneSaid = null;
  }

  async openChat(path: string): Promise<void> {
    this.openedAnew();
    await this.conversation.open(path);
    this.sayEndedTry();
  }

  /** A draft is tried only for as long as Drey runs: a chat whose last answer had one that is on its messages no more says so. */
  private sayEndedTry(): void {
    const last = this.asking() || this.notice() !== null || this.error() !== null ? undefined : [...this.messages()].reverse().find(({ role }) => role === 'agent');
    const ended = last?.skillFiles?.find(({ draft, vaultId, path }) => draft === true && !this.parts.skills.all().some((chip) => chip.vaultId === vaultId && chip.path === path));
    if (ended !== undefined) {
      this.say(this.ports.words.tryEnded(ended.name));
    }
  }

  newChat(): void {
    if (!this.asking()) {
      this.bound = null; // req-697: a chat begun with New chat is general; only a document's own start binds
      this.openedAnew();
      this.conversation.startNew();
    }
  }

  /** The owner's press below an answer that lacked the web: the globe goes on as if he had pressed it. False: no search is set up any more. */
  async turnWebOn(): Promise<boolean> {
    await this.shared.refreshWeb();
    if (this.shared.searchReady() && !this.shared.web()) {
      this.shared.toggleWeb();
    }
    return this.shared.searchReady();
  }

  /** The errand that his message `messageId`, or the one it answers, started; undefined for an ordinary question. */
  errandOf(messageId: string): ErrandStarted | undefined {
    const messages = this.messages();
    const asked = messages.slice(0, messages.findIndex(({ id }) => id === messageId) + 1).filter(({ role }) => role === 'user').at(-1);
    const kept = asked === undefined ? undefined : this.errands.get(this.errandKey(asked.id));
    return kept?.words === asked?.text ? kept?.errand : undefined;
  }

  private errandKey(messageId: string): string {
    return `${this.activeChatPath()}\u0000${messageId}`;
  }

  /** Keeps with his last message what it started; a message that never reached the chat has none. */
  private noteErrand(words: string, errand: ErrandStarted | undefined): void {
    const last = this.messages().filter(({ role }) => role === 'user').at(-1);
    if (last === undefined || last.text !== words) {
      return;
    }
    if (errand === undefined) {
      this.errands.delete(this.errandKey(last.id));
    } else {
      this.errands.set(this.errandKey(last.id), { errand, words });
    }
  }

  /** Sends a question; false when it was not sent (so the composer can keep the text). */
  async ask(question: string, options: AskOptions = {}): Promise<boolean> {
    const { turn, signal, ...own } = options;
    const typed = this.taken?.question === question ? this.taken.typed : undefined;
    const data = { ...own, ...(typed === undefined ? {} : { typed }) };
    // A card's answer is of the chat it stands in; a Retry asks for the chat it cut.
    const sent = await this.conversation.ask(question, { data, onScreen: options.answers !== undefined || options.again === true || options.goOn === true, ...(turn === undefined ? {} : { turn }), ...(signal === undefined ? {} : { signal }) });
    this.preparer.ended(sent);
    if (sent) {
      this.noteErrand(question.trim(), options.errand);
    }
    const { missed } = this;
    this.missed = null;
    if (missed !== null) {
      await this.wrote(missed);
    }
    return sent;
  }

  /**
   * Replay (req-374): rewinds to just before the question `messageId` names (an answer's: the one it replied to), puts that question's attached notes and
   * images back as chips, and returns its text for the composer; null when nothing was rewound.
   */
  async restartFrom(messageId: string): Promise<string | null> {
    const errand = this.errandOf(messageId);
    const removed = await this.conversation.rewind(messageId);
    // What rode the question rides again. The note chip is the open note (addFile re-includes it if it was left
    // out); a `.drafts/` snapshot belongs to a scratch chip that is still there, so it is not attached twice.
    // An errand names its note itself.
    for (const attachment of removed === null || errand !== undefined ? [] : removed.attachments) {
      if (attachment.kind === 'image') {
        this.parts.addImage(attachment.path);
      } else if (!isAutoSavePath(attachment.path, this.shared.chatsDir())) {
        this.parts.addFile(attachment.path);
      }
    }
    this.taken = removed === null ? null : { question: removed.text, ...(removed.meta.typed === undefined ? {} : { typed: removed.meta.typed }) };
    this.parts.skills.giveBack(removed?.meta.skills ?? []);
    return removed?.text ?? null;
  }

  cancelRunning(): void {
    this.conversation.stop();
  }

  /** Stages external files into the vault and adds chips. Returns how many landed. */
  async attachExternal(): Promise<number> {
    // The reference decides where the staged copies land (its attachments/ folder): the chat being built, else the open note.
    try {
      const { staged, skipped } = await this.ports.attachExternal(this.activeChatPath() ?? this.parts.notePath() ?? 'chats/scratch.md');
      staged.forEach((item) => (item.kind === 'image' ? this.parts.addImage(item.path) : this.parts.addFile(item.path)));
      if (skipped.length > 0) {
        this.conversation.say({ notice: `Skipped ${skipped.join(', ')}: not a text or image file.` });
      }
      return staged.length;
    } catch (error) {
      this.conversation.say({ error: ipcErrorMessage(error) });
      return 0;
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.shared.ensureLoaded();
    return () => this.listeners.delete(listener);
  }

  /** req-854: the conversation goes away: its running turn is stopped, its listeners are released. */
  dispose(): void {
    this.conversation.dispose();
    this.offs.splice(0).forEach((off) => off());
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** How a work places the chat, in the base's words. */
function placeOf(work: PanelWork): ModelChatPlace {
  return work.kind === 'note' ? { document: work.key } : work.kind === 'thing' ? { about: work.key } : { day: work.day };
}
