/**
 * The owner's chats on a page a plugin serves (`ctx.chats`, ADR-0215). They are the same chats, answered by the one engine:
 * a message goes the way of a window's, and one chat takes one turn at a time wherever it comes from.
 */
import { randomUUID } from 'node:crypto';
import { isUnasked, keyOfThing, type ChatNoteStore, type TurnRequest, type TurnResult, type TurnSink } from '../../../shared/conversation';
import type { OwnerChat, OwnerChatClick, OwnerChatClicked, OwnerChatEvent, OwnerChatMessage, OwnerChatSent, OwnerChatView, OwnerChats, OwnerChatsState, PluginAbilities, VaultChangeEvent } from '../../../shared/plugin-api';
import { isChatNotePath } from '../../../shared/structural-folders';
import { seenOf } from '../shared/ability-card.js';
import type { AwayAsk } from '../shared/ask-turn.js';
import { answerMessage, findCard, type ChatAnswerMeta, type ChatQuestionMeta } from '../shared/chat-note.js';
import type { NewsTold } from '../shared/news.js';
import type { AbilityCards } from './ability-cards';
import { awayChat, awayTurns, markOf } from './away-view';
import { AskRefused } from './chat-engine';
import type { SentBook, SentPlace } from './sent-book';

export interface AwayChatsDeps {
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
  readonly stop: (turnId: string) => void;
  readonly book: SentBook;
  /** A window that shows the chat reads it again. */
  readonly told: (chat: NewsTold) => void;
  readonly sentence: (key: 'assistant.away.models_off' | 'assistant.away.failed') => string;
  readonly log: (message: string) => void;
}

/** A turn of a page, from its message to its end. */
interface AwayTurn {
  readonly key: string;
  chat: string | null;
  readonly ask: AwayAsk;
  /** Resolves once the book says where the message stands. */
  noted: Promise<void>;
  refused?: string;
}

export class AwayChats implements OwnerChats {
  private readonly turns = new Map<string, AwayTurn>();
  private readonly sending = new Map<string, Promise<OwnerChatSent>>();
  private readonly listeners = new Set<(event: OwnerChatEvent) => void>();

  constructor(private readonly deps: AwayChatsDeps) {}

  state(): Promise<OwnerChatsState> {
    const model = this.deps.model();
    return Promise.resolve(model === null ? { kind: 'models-off' } : { kind: 'on', ...(model.label === undefined ? {} : { model: model.label }) });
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
    const turns = await awayTurns(view.turns, { pressed: (ask) => this.deps.abilities.pressedAway(ask), thing: ({ ability, id }) => this.deps.abilities.thing(ability, id) });
    return { chat: awayChat(view.meta, { unread: unread.includes(chat), running: this.deps.answering(chat) }), turns };
  }

  send(message: OwnerChatMessage): Promise<OwnerChatSent> {
    const { key } = message;
    const running = this.sending.get(key);
    if (running !== undefined) {
      return running;
    }
    const sent = this.sendOnce(message)
      .catch((error: unknown): OwnerChatSent => {
        this.deps.log(`a message from a page was not taken: ${String(error)}`);
        return { kind: 'refused', why: 'failed', text: this.deps.sentence('assistant.away.failed') };
      })
      .finally(() => this.sending.delete(key));
    this.sending.set(key, sent);
    return sent;
  }

  stop(chat: string): Promise<boolean> {
    const running = [...this.turns].filter(([, turn]) => turn.chat === chat);
    running.forEach(([turnId]) => this.deps.stop(turnId));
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
    if (does === 'discard') {
      return { kind: (await this.deps.cards.discard({ chat, id })) ? 'settled' : 'gone' };
    }
    if (markOf(card.ask) !== seen) {
      return { kind: 'changed' };
    }
    const pressed = await this.deps.cards.press({ chat, id, seen: seenOf(card.ask) }, true);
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
    return this.turns.get(turnId)?.ask;
  }

  /** His message of any turn stands in its chat. */
  asked(turnId: string, { chat, at, turn: place }: NonNullable<SentPlace>): void {
    const turn = this.turns.get(turnId);
    if (turn !== undefined) {
      turn.chat = chat;
      turn.noted = this.deps.book.set(turn.key, { chat, at, turn: place }).catch((error: unknown) => this.deps.log(`where a message from a page stands was not kept: ${String(error)}`));
      this.deps.told({ chat, day: false });
    }
    this.tell({ kind: 'began', chat, ...(turn === undefined ? {} : { key: turn.key }) });
    this.tell({ kind: 'chats' });
  }

  /** Runs a turn of the engine, a window's too: the pages hear when it is over. */
  async follow<T extends { readonly chatPath: string }>(turnId: string, asked: string | null, work: () => Promise<T>): Promise<T> {
    let chat = asked;
    try {
      const done = await work();
      chat = done.chatPath;
      return done;
    } catch (error) {
      const turn = this.turns.get(turnId);
      if (turn !== undefined) {
        chat = turn.chat ?? chat;
        turn.refused = error instanceof AskRefused ? error.message : undefined;
      }
      throw error;
    } finally {
      if (chat !== null) {
        this.tell({ kind: 'ended', chat });
      }
      this.tell({ kind: 'chats' });
    }
  }

  /** Something in a vault changed. */
  async changed({ path, vaultId }: Pick<VaultChangeEvent, 'path' | 'vaultId'>): Promise<void> {
    const home = await this.deps.home();
    if (path === undefined) {
      this.tell({ kind: 'chats' });
    } else if (home !== null && (vaultId ?? home.vaultId) === home.vaultId && isChatNotePath(path, home.chatsDir)) {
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
      return before === null ? { kind: 'cut', chat: null } : this.standing(before);
    }
    if (this.deps.model() === null) {
      return { kind: 'refused', why: 'models-off', text: sentence('assistant.away.models_off') };
    }
    if (message.chat !== null && !(await this.isChat(message.chat))) {
      return { kind: 'refused', why: 'failed', text: sentence('assistant.away.failed') };
    }
    const { text, answers } = await this.wordsOf(message);
    // Before the turn: a Drey that ends in it must not begin it a second time.
    await book.set(message.key, null).catch(async (error: unknown) => {
      await book.drop(message.key).catch(() => undefined);
      throw error;
    });
    const own: AwayAsk = {
      typed: true,
      ...(message.about === undefined ? {} : { about: keyOfThing(message.about) }),
      ...(message.things === undefined ? {} : { things: [...message.things] }),
      ...(answers.length === 0 ? {} : { answers }),
    };
    return this.run(message, own, text);
  }

  private async run(message: OwnerChatMessage, ask: AwayAsk, text: string): Promise<OwnerChatSent> {
    const turnId = randomUUID();
    const turn: AwayTurn = { key: message.key, chat: message.chat, ask, noted: Promise.resolve() };
    this.turns.set(turnId, turn);
    try {
      const result = await this.deps.run({ turnId, conversation: { id: message.chat }, text, vaults: [], web: true }, this.sinkOf(turn));
      await turn.noted;
      if (result.conversationId !== undefined && result.error === undefined && result.cancelled !== true) {
        this.deps.told({ chat: result.conversationId, day: false });
        return { kind: 'answered', chat: result.conversationId };
      }
      return await this.refusedOf(turn, result);
    } finally {
      this.turns.delete(turnId);
    }
  }

  /** The engine took the message out of the chat again, so the page may send it anew under the same key. */
  private async refusedOf(turn: AwayTurn, result: TurnResult): Promise<OwnerChatSent> {
    await this.deps.book.drop(turn.key).catch((error: unknown) => this.deps.log(`a message from a page was not forgotten: ${String(error)}`));
    if (turn.chat !== null) {
      this.deps.told({ chat: turn.chat, day: false });
    }
    if (result.cancelled === true) {
      return { kind: 'refused', why: 'stopped', text: '' };
    }
    this.deps.log(`a message from a page has no answer: ${result.error ?? 'no reason given'}`);
    return { kind: 'refused', why: 'failed', text: turn.refused ?? this.deps.sentence('assistant.away.failed') };
  }

  private sinkOf(turn: AwayTurn): TurnSink {
    return {
      delta: (text) => (turn.chat === null ? undefined : this.tell({ kind: 'words', chat: turn.chat, text })),
      reasoning: () => undefined,
      step: () => undefined,
    };
  }

  /** What became of a message an earlier Drey took. */
  private async standing({ chat, at, turn: place }: NonNullable<SentPlace>): Promise<OwnerChatSent> {
    const turns = (await this.deps.store.read(chat).catch(() => null))?.turns ?? [];
    if (turns[place]?.role !== 'user' || turns[place].at !== at) {
      return { kind: 'cut', chat: null };
    }
    const next = turns.slice(place + 1).find((turn) => !isUnasked(turn));
    return next?.role === 'assistant' ? { kind: 'answered', chat } : { kind: 'cut', chat };
  }

  /** His message as the chat keeps it: what he picked under each question, then his words. */
  private async wordsOf({ chat, text, answers = [] }: OwnerChatMessage): Promise<{ readonly text: string; readonly answers: ChatAnswerMeta[] }> {
    if (chat === null || answers.length === 0) {
      return { text, answers: [] };
    }
    const last = (await this.deps.store.read(chat)).turns.filter((turn) => !isUnasked(turn)).at(-1);
    const questions: readonly ChatQuestionMeta[] = last?.role === 'assistant' ? (last.meta.questions ?? []) : [];
    const picked = answers.flatMap(({ question, picked: ticks, own }): ChatAnswerMeta[] => {
      const asked = questions.find(({ q }) => q === question);
      return asked === undefined ? [] : [{ q: question, ticks: ticks.filter((tick) => asked.options[tick] !== undefined), ...(own === undefined || own.trim() === '' ? {} : { own }) }];
    });
    return { text: [answerMessage(questions, picked), text].filter((part) => part.trim() !== '').join('\n\n'), answers: picked };
  }

  /** Only a chat of the list: a page names it, and anything else would be a note. */
  private async isChat(chat: string): Promise<boolean> {
    return (await this.deps.store.list()).some(({ id }) => id === chat);
  }

  private tell(event: OwnerChatEvent): void {
    this.listeners.forEach((listener) => listener(event));
  }
}
