/**
 * The owner's chats on a page a plugin serves (`ctx.chats`, ADR-0215). They are the same chats, answered by the one engine:
 * a message goes the way of a window's, and one chat takes one turn at a time wherever it comes from.
 */
import { randomUUID } from 'node:crypto';
import { keyOfThing, type ChatNoteStore, type TurnRequest, type TurnResult, type TurnSink } from '../../../shared/conversation';
import type { OwnerChat, OwnerChatAnswered, OwnerChatAnswering, OwnerChatClick, OwnerChatClicked, OwnerChatEvent, OwnerChatFile, OwnerChatMessage, OwnerChatProfiles, OwnerChatSent, OwnerChatView, OwnerChatWaiting, OwnerChats, OwnerChatsState, PluginAbilities, VaultChangeEvent } from '../../../shared/plugin-api';
import { isChatNotePath } from '../../../shared/structural-folders';
import { seenOf } from '../shared/ability-card.js';
import type { AwayAsk } from '../shared/ask-turn.js';
import type { AwayRun } from '../shared/away.js';
import { findCard, type ChatAnswerMeta, type ChatNoteView } from '../shared/chat-note.js';
import type { NewsTold } from '../shared/news.js';
import type { BackWork } from '../shared/own-answer.js';
import type { AbilityCards } from './ability-cards';
import { askingIn, foundAt, wordsOf } from './away-message';
import type { AwayFiles } from './away-files';
import { AwayPictures, type PictureFiles, type RefusedWords } from './away-pictures';
import { awayChat, awayTurns, markOf } from './away-view';
import { AskRefused } from './chat-engine';
import { ChatTurns } from './chat-turns';
import type { OwnEnd } from './own-answers';
import type { SentBook, SentPlace } from './sent-book';
import { WaitingQuestions } from './waiting-questions';

export type AwayAnswering = Pick<OwnerChatView, 'model' | 'profiles' | 'refused'>;

export interface AwayChatsDeps {
  /** Who answers the next message of a chat, or why nobody does. */
  readonly answers?: (view: ChatNoteView) => Promise<AwayAnswering>;
  /** Who can answer a new chat; absent: there is nothing to choose. */
  readonly profiles?: () => OwnerChatProfiles | undefined;
  /** The model that answers, as the owner reads it; null: language models are off. */
  readonly model: () => { readonly label?: string } | null;
  /** The chats folder of the workspace in front and its vault; null: none is open. */
  readonly home: () => Promise<{ readonly vaultId: string; readonly chatsDir: string } | null>;
  readonly store: Pick<ChatNoteStore, 'list' | 'read'>;
  readonly answering: (chat: string) => boolean;
  readonly news: { unread(): Promise<readonly string[]>; seen(chat: string): Promise<void> };
  readonly cards: Pick<AbilityCards, 'press' | 'discard'>;
  readonly abilities: Pick<PluginAbilities, 'pressedAway' | 'thing'>;
  /** Drey runs the turn on the Assistant's own responder. */
  readonly run: (turn: TurnRequest, sink: TurnSink) => Promise<TurnResult>;
  /** The same for a turn no page sent. */
  readonly runOwn: (turn: TurnRequest, sink: TurnSink) => Promise<TurnResult>;
  /** A window runs his answer to her questions, as one he sends there. */
  readonly atDesk: (turn: DeskAnswer) => Promise<TurnResult>;
  readonly stop: (turnId: string) => void;
  readonly book: SentBook;
  /** A window that shows the chat reads it again. */
  readonly told: (chat: NewsTold) => void;
  /** Every turn of a page there is, each time one begins or ends. */
  readonly runs: (runs: readonly AwayRun[]) => void;
  readonly pictures: PictureFiles;
  readonly files: AwayFiles;
  readonly sentence: (key: Parameters<RefusedWords>[0] | 'assistant.away.models_off' | 'assistant.away.failed', params?: { path: string }) => string;
  readonly log: (message: string) => void;
}

export interface DeskAnswer {
  readonly turnId: string;
  readonly chat: string;
  readonly text: string;
  readonly answers: readonly ChatAnswerMeta[];
}

/** A turn of a page, from its message to its end. */
interface AwayTurn {
  readonly key: string;
  /** His whole message. */
  readonly text: string;
  readonly ask: AwayAsk;
  readonly pictures: AwayPictures;
  /** Null: its question stands in no chat yet. */
  place: SentPlace;
  /** Resolves once the book says where the message stands. */
  noted: Promise<void>;
  refused?: string;
}

export class AwayChats implements OwnerChats {
  private readonly turns = new Map<string, AwayTurn>();
  /** The answers she gives by herself. */
  private readonly own = new Map<string, { readonly back: BackWork; stopped: boolean }>();
  private readonly running: ChatTurns;
  private readonly sending = new Map<string, Promise<OwnerChatAnswered>>();
  private readonly questions: WaitingQuestions;
  private readonly listeners = new Set<(event: OwnerChatEvent) => void>();

  constructor(private readonly deps: AwayChatsDeps) {
    this.running = new ChatTurns(deps.runs);
    this.questions = new WaitingQuestions(deps.store);
  }

  state(): Promise<OwnerChatsState> {
    const model = this.deps.model();
    const profiles = this.deps.profiles?.();
    return Promise.resolve(model === null ? { kind: 'models-off' } : { kind: 'on', ...(model.label === undefined ? {} : { model: model.label }), ...(profiles === undefined ? {} : { profiles }) });
  }

  async list(): Promise<readonly OwnerChat[]> {
    const [chats, unread] = await Promise.all([this.deps.store.list(), this.deps.news.unread()]);
    return chats.map((meta) => awayChat(meta, { unread: unread.includes(meta.id), running: this.deps.answering(meta.id) }));
  }

  async read(chat: string): Promise<OwnerChatView | null> {
    if (!(await this.isChat(chat))) {
      return null;
    }
    const [view, unread] = await Promise.all([this.deps.store.read(chat).catch(() => null), this.deps.news.unread()]);
    if (view === null) {
      return null;
    }
    const turns = await awayTurns(view.turns, { pressed: (ask) => this.deps.abilities.pressedAway(ask), thing: ({ ability, id }) => this.deps.abilities.thing(ability, id), files: (all) => this.deps.files.of(chat, all) });
    const answering = await this.deps.answers?.(view);
    return { chat: awayChat(view.meta, { unread: unread.includes(chat), running: this.deps.answering(chat) }), ...answering, turns };
  }

  async file(chat: string, id: string): Promise<OwnerChatFile | null> {
    return (await this.isChat(chat)) ? this.deps.files.open(chat, (await this.deps.store.read(chat)).turns, id) : null;
  }

  waiting(): Promise<readonly OwnerChatWaiting[]> {
    return this.questions.list();
  }

  send(message: OwnerChatMessage): Promise<OwnerChatSent> {
    return this.once(message.key, () => this.sendOnce(message));
  }

  answer(answering: OwnerChatAnswering): Promise<OwnerChatAnswered> {
    return this.once<OwnerChatAnswered>(answering.key, () => this.answerOnce(answering));
  }

  private once<T extends OwnerChatAnswered>(key: string, work: () => Promise<T>): Promise<T | OwnerChatSent> {
    const running = this.sending.get(key);
    if (running !== undefined) {
      return running as Promise<T>;
    }
    const sent = work()
      .catch((error: unknown): OwnerChatSent => {
        this.deps.log(`a message from a page was not taken: ${String(error)}`);
        return { kind: 'refused', why: 'failed', text: this.deps.sentence('assistant.away.failed') };
      })
      .finally(() => this.sending.delete(key));
    this.sending.set(key, sent);
    return sent;
  }

  runs(): readonly AwayRun[] {
    return this.running.away();
  }

  stop(chat: string): Promise<boolean> {
    const running = this.running.of(chat);
    for (const turnId of running) {
      const own = this.own.get(turnId);
      if (own !== undefined) {
        own.stopped = true;
      }
      this.deps.stop(turnId);
    }
    return Promise.resolve(running.length > 0);
  }

  async seen(chat: string): Promise<void> {
    await this.deps.news.seen(chat);
    this.tell({ kind: 'chats' });
  }

  async click({ chat, card: id, seen, does }: OwnerChatClick): Promise<OwnerChatClicked> {
    const card = (await this.isChat(chat)) ? findCard((await this.deps.store.read(chat)).turns, id) : null;
    if (card === null) {
      return { kind: 'gone' };
    }
    if (markOf(card.ask) !== seen) {
      return { kind: 'changed' };
    }
    const shown = { chat, id, seen: seenOf(card.ask) };
    if (does === 'discard') {
      return { kind: (await this.deps.cards.discard(shown)) ? 'settled' : 'gone' };
    }
    const pressed = await this.deps.cards.press(shown, true);
    if (pressed.kind !== 'refused') {
      return pressed;
    }
    return pressed.why === 'desk' ? { kind: 'desk' } : { kind: 'refused', ...(pressed.text === undefined ? {} : { text: pressed.text }) };
  }

  onChange(listener: (event: OwnerChatEvent) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** What the message of a turn asks besides its words. */
  askOf(turnId: string): AwayAsk | undefined {
    const own = this.own.get(turnId);
    return own === undefined ? this.turns.get(turnId)?.ask : { back: own.back };
  }

  /** An answer she gives by herself (ADR-0227) runs like a turn of a page: every side shows it, and he can stop it from each. */
  async answerOwn(chat: string, back: BackWork, { vaultIds, away }: { readonly vaultIds: readonly string[]; readonly away: boolean }): Promise<OwnEnd> {
    const turnId = randomUUID();
    const turn = { back, stopped: false };
    this.own.set(turnId, turn);
    this.running.begin(turnId, chat, true);
    this.tell({ kind: 'began', chat });
    try {
      const run = away ? this.deps.run : this.deps.runOwn;
      const { error, cancelled } = await run({ turnId, conversation: { id: chat }, text: '', vaults: away ? [] : [...vaultIds], web: false }, this.sinkOf({ place: { chat } }));
      if (cancelled === true) {
        return { kind: turn.stopped ? 'stopped' : 'ended' };
      }
      return error === undefined ? { kind: 'answered' } : { kind: 'failed', why: error };
    } finally {
      this.own.delete(turnId);
      this.running.end(turnId);
    }
  }

  /** Why the message of a turn cannot be answered, before anything was written. */
  refuse(turnId: string, why: string): void {
    const turn = this.turns.get(turnId);
    if (turn !== undefined) {
      turn.refused = why;
    }
  }

  /** His message of any turn stands in its chat. */
  asked(turnId: string, { chat, at, turn: place }: NonNullable<SentPlace>): void {
    const turn = this.turns.get(turnId);
    this.running.stands(turnId, chat);
    if (turn !== undefined) {
      turn.place = { chat, at, turn: place };
      turn.noted = this.deps.book.set(turn.key, turn.place).catch((error: unknown) => this.deps.log(`where a message from a page stands was not kept: ${String(error)}`));
      this.deps.told({ chat, day: false });
    }
    this.tell({ kind: 'began', chat, ...(turn === undefined ? {} : { key: turn.key }) });
    this.tell({ kind: 'chats' });
  }

  /** Runs a turn of the engine, a window's too: the pages hear when it is over, and can stop it. */
  async follow<T extends { readonly chatPath: string }>(turnId: string, asked: string | null, work: () => Promise<T>): Promise<T> {
    let chat = asked;
    const ofWindow = !this.running.has(turnId);
    if (ofWindow) {
      this.running.begin(turnId, asked, false);
    }
    try {
      const done = await work();
      chat = done.chatPath;
      return done;
    } catch (error) {
      const turn = this.turns.get(turnId);
      if (turn !== undefined) {
        chat = turn.place?.chat ?? chat;
        turn.refused = error instanceof AskRefused ? error.message : undefined;
      }
      throw error;
    } finally {
      if (ofWindow) {
        this.running.end(turnId);
      }
      if (chat !== null) {
        this.tell({ kind: 'ended', chat });
      }
      this.tell({ kind: 'chats' });
    }
  }

  /** Something in a vault changed. */
  async changed({ path, vaultId }: Pick<VaultChangeEvent, 'path' | 'vaultId'>): Promise<void> {
    this.deps.files.changed();
    const home = await this.deps.home();
    if (path === undefined) {
      this.tell({ kind: 'chats' });
    } else if (home !== null && (vaultId ?? home.vaultId) === home.vaultId && isChatNotePath(path, home.chatsDir)) {
      this.questions.forget(path);
      this.tell({ kind: 'chat', chat: path });
      this.tell({ kind: 'chats' });
    }
  }

  /** The list, or whether the chats can answer, may be another. */
  readonly look = (): void => this.tell({ kind: 'chats' });

  private async sendOnce(message: OwnerChatMessage): Promise<OwnerChatSent> {
    const { book, sentence } = this.deps;
    const before = await book.placeOf(message.key);
    if (before !== undefined) {
      return before === null ? { kind: 'cut', chat: null } : this.standing(before, message.text);
    }
    if (this.deps.model() === null) {
      return { kind: 'refused', why: 'models-off', text: sentence('assistant.away.models_off') };
    }
    if (message.chat !== null && !(await this.isChat(message.chat))) {
      return { kind: 'refused', why: 'failed', text: sentence('assistant.away.failed') };
    }
    const { text, answers } = wordsOf(message, message.chat === null ? null : askingIn((await this.deps.store.read(message.chat)).turns));
    const pictures = await AwayPictures.keep(message, this.deps.pictures, this.deps.home);
    const own: AwayAsk = {
      typed: true,
      // Another profile brings its own model and effort.
      ...(message.profile === undefined ? {} : { profile: message.profile, pickedModel: null, effort: null }),
      ...(message.about === undefined ? {} : { about: keyOfThing(message.about) }),
      ...(message.things === undefined ? {} : { things: [...message.things] }),
      ...(answers.length === 0 ? {} : { answers }),
      ...pictures.ask(),
    };
    return this.run(message.chat, { key: message.key, text, ask: own, pictures, place: null, noted: Promise.resolve() }, false);
  }

  /** Nothing goes into a chat that went on: its turns are read last, and from there to the start of the turn nothing is awaited. */
  private async answerOnce({ key, chat, at, answers, desk }: OwnerChatAnswering): Promise<OwnerChatAnswered> {
    const { book, sentence, store } = this.deps;
    const before = await book.placeOf(key);
    const pictures = await AwayPictures.keep({ chat }, this.deps.pictures, this.deps.home);
    const turns = (await this.isChat(chat)) ? (await store.read(chat)).turns : [];
    const asked = turns.find((turn) => turn.role === 'assistant' && turn.at === at && turn.meta.questions !== undefined) ?? null;
    const words = wordsOf({ text: '', answers }, asked);
    const open = asked !== null && askingIn(turns) === asked && words.text !== '';
    if (before !== undefined) {
      const stood = before === null ? null : await this.standing(before, words.text);
      if (stood !== null && (stood.kind === 'answered' || stood.chat !== null)) {
        return stood;
      }
      // It was cut before it stood in the chat: while the questions wait it can go once more.
      if (!open) {
        return { kind: 'cut', chat: null };
      }
    }
    if (this.deps.model() === null) {
      return { kind: 'refused', why: 'models-off', text: sentence('assistant.away.models_off') };
    }
    // What runs there is his next message.
    if (!open || this.running.of(chat).length > 0) {
      return { kind: 'over' };
    }
    return this.run(chat, { key, text: words.text, ask: { typed: true, answers: words.answers }, pictures, place: null, noted: Promise.resolve() }, desk === true);
  }

  private async run(chat: string | null, turn: AwayTurn, desk: boolean): Promise<OwnerChatSent> {
    const turnId = randomUUID();
    const { text } = turn;
    const { book } = this.deps;
    this.turns.set(turnId, turn);
    this.running.begin(turnId, chat, true);
    try {
      // Before the turn: a Drey that ends in it must not begin it a second time.
      await book.set(turn.key, null).catch(async (error: unknown) => {
        await Promise.all([book.drop(turn.key).catch(() => undefined), turn.pictures.drop()]);
        throw error;
      });
      const result = await (desk && chat !== null
        ? this.deps.atDesk({ turnId, chat, text, answers: turn.ask.answers ?? [] })
        : this.deps.run({ turnId, conversation: { id: chat }, text, vaults: [], web: true }, this.sinkOf(turn)));
      await turn.noted;
      if (result.conversationId !== undefined && result.error === undefined && result.cancelled !== true) {
        this.deps.told({ chat: result.conversationId, day: false });
        const left = turn.pictures.left(result.refused ?? [], this.deps.sentence);
        return { kind: 'answered', chat: result.conversationId, ...(left === '' ? {} : { left }) };
      }
      return await this.refusedOf(turn, result);
    } finally {
      this.turns.delete(turnId);
      this.running.end(turnId);
    }
  }

  /**
   * The engine takes a message without an answer out of the chat again, and the page may send it anew under the same key.
   * Where it could not (the note changed meanwhile), the key is kept: sent again, it would stand there twice.
   */
  private async refusedOf(turn: AwayTurn, result: TurnResult): Promise<OwnerChatSent> {
    if (result.cancelled !== true) {
      this.deps.log(`a message from a page has no answer: ${result.error ?? 'no reason given'}`);
    }
    const { place } = turn;
    if (place !== null) {
      this.deps.told({ chat: place.chat, day: false });
      if (await this.stands(place, turn.text)) {
        return { kind: 'cut', chat: place.chat };
      }
    }
    await Promise.all([this.deps.book.drop(turn.key).catch((error: unknown) => this.deps.log(`a message from a page was not forgotten: ${String(error)}`)), turn.pictures.drop()]);
    return result.cancelled === true ? { kind: 'refused', why: 'stopped', text: '' } : { kind: 'refused', why: 'failed', text: turn.refused ?? this.deps.sentence('assistant.away.failed') };
  }

  /** A chat that is there and cannot be read counts as holding it. */
  private async stands(place: NonNullable<SentPlace>, text: string): Promise<boolean> {
    const view = await this.deps.store.read(place.chat).catch(() => null);
    return view === null ? this.isChat(place.chat).catch(() => true) : foundAt(view.turns, place, text) !== 'gone';
  }

  private sinkOf(turn: { readonly place: Pick<NonNullable<SentPlace>, 'chat'> | null }): TurnSink {
    return {
      delta: (text) => (turn.place === null ? undefined : this.tell({ kind: 'words', chat: turn.place.chat, text })),
      reasoning: () => undefined,
      step: () => undefined,
    };
  }

  private async standing(place: NonNullable<SentPlace>, text: string): Promise<Exclude<OwnerChatSent, { kind: 'refused' }>> {
    const { chat } = place;
    const found = foundAt((await this.deps.store.read(chat).catch(() => null))?.turns ?? [], place, text);
    return found === 'answered' ? { kind: 'answered', chat } : { kind: 'cut', chat: found === 'open' ? chat : null };
  }

  /** Only a chat of the list: a page names it, and anything else would be a note. */
  private async isChat(chat: string): Promise<boolean> {
    return (await this.deps.store.list()).some(({ id }) => id === chat);
  }

  private tell(event: OwnerChatEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }
}
