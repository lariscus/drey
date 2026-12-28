import type {
  ChatNoteTurn,
  ChatNoteView,
  ConversationMeta,
  ModelAskOptions,
  ModelChatPlace,
  StreamingTurn,
  TurnRequest,
  TurnResult,
} from '../../../../shared/conversation';
import type { ConversationMessage, ModelConversation, ModelConversationSpec } from '../../../../shared/plugin-api/renderer';
import { chatsAt } from './chat-list';
import type { ModelConversationPorts } from './model-conversation-ports';
import { OpenNote } from './open-note';
import { TurnStream } from './streaming';
import { ChatMessages, questionAt } from './turn-messages';
import { lineOfFailure, untilAborted, withRefused, type TurnLine } from './turn-lines';
import { shownFrom, writtenLine, writtenOrThrow } from './turn-outcome';

/** One conversation over the base's chat notes (req-962; the Assistant's `AssistantState` until then). See `ModelConversation`. */
export class BaseModelConversation implements ModelConversation {
  readonly id = crypto.randomUUID();
  private chatId: string | null = null;
  /** What a new chat binds to. */
  private document: string | null = null;
  private about: string | null = null;
  /** Counts the new chats, from the moment a switch to one begins: a turn for an earlier one is not taken. */
  private fresh = 0;
  /** Counts the placings, so a slow listing never lands over a later one. */
  private placing = 0;
  private question: string | null = null;
  private by: string | null = null;
  private startedAt: number | null = null;
  private gone = false;
  private run: AbortController | null = null;
  private noticeLine: string | null = null;
  private errorLine: string | null = null;
  private readonly stream = new TurnStream(() => this.changed());
  private readonly listeners = new Set<() => void>();
  private readonly note: OpenNote;
  private readonly drawn: ChatMessages;
  private readonly offs: (() => void)[];

  constructor(
    private readonly spec: ModelConversationSpec,
    private readonly ports: ModelConversationPorts,
  ) {
    this.drawn = new ChatMessages(ports.t, spec.cards?.bind(spec), spec.liveCards?.bind(spec));
    this.note = new OpenNote({ read: (chat) => ports.read(chat), annotations: (chat) => ports.annotations(chat), changed: () => this.changed() });
    this.offs = [ports.list.subscribe(() => this.changed()), ports.onWritten((chat, by) => this.written(chat, by))];
  }

  chat = (): string | null => this.chatId;
  newChatToken = (): string | null => (this.chatId === null ? `${this.id}:${this.fresh}` : null);
  messages = (): readonly ConversationMessage[] => this.drawn.of(this.note.chat(), this.note.view());
  live = (): readonly ConversationMessage[] => this.drawn.live(this.chatId, this.note.view(), { question: this.question, streaming: this.stream.current(), by: this.by });
  /** The note as read, the words and the stream of the running turn (below): the base's own, not on the SDK. */
  view = (): ChatNoteView | null => this.note.view();
  chats = (): readonly ConversationMeta[] => this.ports.list.all();
  chatsFailed = (): boolean => this.ports.list.failed();
  refreshChats = (): Promise<void> => this.ports.list.refresh();
  asking = (): boolean => this.run !== null;
  since = (): number | null => this.startedAt;
  pending = (): string | null => this.question;
  streaming = (): StreamingTurn | null => this.stream.current();
  notice = (): string | null => this.noticeLine;
  error = (): string | null => this.errorLine;

  say(line: TurnLine): void {
    this.setLines(line);
    this.changed();
  }

  async open(chat: string): Promise<void> {
    if (this.asking()) {
      return;
    }
    this.placing += 1; // the owner's pick stands over a placing still listing
    this.setLines({});
    this.chatId = chat;
    this.changed();
    try {
      await this.note.load(chat);
    } catch (error) {
      this.note.clear();
      this.setLines(lineOfFailure(error, this.ports.t));
    }
    this.changed();
  }

  startNew(): void {
    if (this.asking()) {
      return;
    }
    this.placing += 1; // a placing still under way is superseded
    this.fresh += 1;
    this.document = this.about = null; // req-697: only a document's or a thing's own start binds
    this.showNew();
  }

  async place(place: ModelChatPlace, chat?: string | null): Promise<void> {
    if (this.asking()) {
      return;
    }
    const turn = ++this.placing;
    this.fresh += 1;
    this.document = 'document' in place ? place.document : null;
    this.about = 'about' in place ? place.about : null;
    this.changed();
    await this.ports.list.refresh();
    if (this.ports.list.failed() || turn !== this.placing || this.asking()) {
      return;
    }
    const to = chat === null ? null : (chat ?? chatsAt(this.chats(), place)[0]?.id ?? null);
    if (to === null) {
      this.showNew();
    } else if (to !== this.chatId || this.view() === null) {
      await this.open(to);
    }
  }

  async ask(question: string, options: ModelAskOptions = {}): Promise<boolean> {
    const text = question.trim();
    if (text === '' || this.gone || this.asking()) {
      return false;
    }
    if (options.onScreen === true && !this.note.stands(this.chatId)) {
      return false; // what it answers is of the chat being left: it never goes into the next one
    }
    if (!this.ports.llmEnabled()) {
      this.say({ error: this.ports.t('conversation.model.off') });
      return false;
    }
    const run = new AbortController();
    const stop = (): void => run.abort();
    this.run = run;
    this.question = text;
    this.say({});
    options.signal?.addEventListener('abort', stop, { once: true });
    if (options.signal?.aborted === true) {
      stop();
    }
    try {
      const result = await this.send(text, options, run.signal);
      await this.settle(result);
      return true;
    } catch (error) {
      this.setLines(lineOfFailure(error, this.ports.t));
      return false;
    } finally {
      options.signal?.removeEventListener('abort', stop);
      this.ended();
      this.run = null;
      this.changed();
      if (this.chatId !== null && !this.note.stands(this.chatId)) {
        this.note.reread(this.chatId); // written by another while this one was busy
      }
    }
  }

  stop(): void {
    this.run?.abort();
  }

  async rewind(messageId: string): Promise<ChatNoteTurn | null> {
    const chat = this.chatId;
    if (chat === null || this.asking() || !this.note.stands(chat)) {
      return null; // also while the next chat is read: the message named is still the last one's
    }
    const turns = this.view()?.turns ?? [];
    const asked = questionAt(this.drawn.idsOf(chat), turns, messageId) ?? questionAt(chat, turns, messageId);
    if (asked === null) {
      return null;
    }
    this.setLines({});
    try {
      // D-313: main cuts only while the note from there on is what is shown; a write from elsewhere may have changed it.
      const cut = await this.ports.truncate(chat, asked.index, shownFrom(turns, asked.index), this.id);
      if (chat === this.chatId) {
        await this.note.load(chat); // else another was opened meanwhile, and is being read
        this.setLines(cut === 'moved' ? { notice: this.ports.t('conversation.model.moved') } : {});
      }
      this.changed();
      await this.refreshChats();
      return cut === 'cut' ? asked.turn : null;
    } catch (error) {
      this.setLines(lineOfFailure(error, this.ports.t));
      this.changed();
      return null;
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.ports.list.ensureLoaded();
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    if (this.gone) {
      return;
    }
    this.gone = true;
    this.stop(); // nothing streams on without a Stop (ADR-0014)
    this.offs.splice(0).forEach((off) => off());
    this.listeners.clear();
    this.note.clear();
    this.ports.disposed?.();
  }

  /** One turn, from its preparing until main wrote it; what it throws means: nothing is in the chat note. */
  private async send(text: string, options: ModelAskOptions, signal: AbortSignal): Promise<TurnResult> {
    const { turn, data } = options;
    const conversation = { id: this.chatId }; // the chat he sent it in, before anything is waited for
    const ask = { text, document: this.document, signal, ...(this.about === null ? {} : { about: this.about }), ...(turn === undefined ? {} : { turn }), ...(data === undefined ? {} : { data }) };
    const { parts, notice, by } = await untilAborted(this.spec.prepare(ask), signal);
    if (!Array.isArray(parts.vaults)) {
      // Main would fall back to what the responder may read at most: wider than the owner's chip says.
      throw new Error(this.ports.t('conversation.model.no_vaults'));
    }
    this.noticeLine = notice ?? null;
    this.by = by ?? null;
    return this.runInMain({ ...parts, turnId: crypto.randomUUID(), conversation, text }, signal);
  }

  /** The turn is written. Whatever fails from here on is the error line, never an unsent message: never rejects. */
  private async settle(result: TurnResult): Promise<void> {
    this.ended();
    try {
      const chat = result.conversationId ?? this.chatId;
      if (chat === null) {
        throw new Error(this.ports.t('conversation.model.no_chat'));
      }
      if (this.chatId === null) {
        this.drawn.began(chat);
      }
      this.chatId = chat;
      this.noticeLine = withRefused(this.noticeLine, result, this.ports.t);
      this.errorLine = writtenLine(result, this.ports.t); // D-314: beside the answer
      await this.note.load(chat);
      this.changed();
      const said = await this.spec.landed?.(result);
      if (said?.notice !== undefined) {
        this.noticeLine = withRefused(said.notice, result, this.ports.t);
      }
    } catch (error) {
      this.errorLine = lineOfFailure(error, this.ports.t).error ?? null;
    }
    this.changed();
    await this.refreshChats();
  }

  private async runInMain(turn: TurnRequest, signal: AbortSignal): Promise<TurnResult> {
    const sink = this.stream.begin(turn.turnId);
    this.startedAt = Date.now();
    this.changed();
    const handle = this.ports.start(turn, sink);
    const cancel = (): void => handle.cancel();
    signal.addEventListener('abort', cancel, { once: true });
    try {
      return writtenOrThrow(await handle.result);
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  }

  private ended(): void {
    this.stream.end();
    this.question = null;
    this.startedAt = null;
  }

  private showNew(): void {
    this.chatId = null;
    this.note.clear();
    this.say({});
  }

  /** req-854: the chat on screen was written by another; until it is read again its turns may stand elsewhere, so none is acted on. */
  private written(chat: string, by?: string): void {
    if (chat !== this.chatId || by === this.id) {
      return;
    }
    this.note.outdated();
    if (!this.asking()) {
      this.note.reread(chat);
    }
  }

  private setLines(line: TurnLine): void {
    this.noticeLine = line.notice ?? null;
    this.errorLine = line.error ?? null;
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
