/**
 * Pia speaks without being asked (ADR-0214): only of what a plugin lists as waiting for the owner, broken or the answer he
 * asked for, each once, in the plugin's own sentence. No model runs, so nothing is started, offered or searched. What
 * comes of something he asked for stands in the chat he asked in, all else in the chat of the thing or in the general chat of the day, and never in a chat in which he writes or she answers: that is looked at again after.
 * Once all he ordered with one message is back, a model does run, for the answer over all of it (ADR-0227, `own-answers.ts`).
 */
import { dayOfChat, keyOfThing, newsText, type ChatNoteStore, type ConversationMeta } from '../../../shared/conversation';
import type { AbilityDone, AbilityNewsList, AbilityNewsSaid, PluginAbilities } from '../../../shared/plugin-api';
import { formatDateTime } from '../../../shared/timestamp';
import type { ChatNewsMeta } from '../shared/chat-note.js';
import type { NewsTold } from '../shared/news.js';
import { AskedIn } from './asked-in';
import { OwnAnswers, type OrderedBy, type OwnAnswersDeps } from './own-answers';
import type { NewsBooks } from './news-books';
import { occasionOf, partsOf, thingOfTold, toldEntry, toldOf, type Told } from './told-news';

/** Reports of one piece of work come one after the other: those of this time are one message. */
export const TOGETHER_MS = 2_000;
/** A pause in which he thinks about the next words. Without an end, a draft he left would keep her silent. */
export const TYPING_MS = 10_000;

interface Home {
  readonly vaultId: string;
  readonly vaultIds: readonly string[];
  readonly workspaceId: string | null;
}

interface Item extends AbilityNewsSaid {
  readonly ability: string;
  /** The chat in which he asked for it. */
  readonly asked?: string;
}

export interface PluginNewsDeps {
  /** Whether language models are on. */
  readonly enabled: () => boolean;
  /** *Speaks by herself*. Off, only what he asked for is said. */
  readonly speaksUp: () => boolean;
  readonly abilities: Pick<PluginAbilities, 'news'> & OwnAnswersDeps['abilities'];
  readonly home: () => Promise<Home | null>;
  readonly store: Pick<ChatNoteStore, 'list' | 'read' | 'create' | 'append'>;
  readonly newChat: () => { readonly provider: string; readonly model: string | null };
  readonly turns: {
    /** Whether the model that answers the chat may; null: the default profile's. */
    mayReadPrivate(chat: string | null): Promise<boolean>;
    /** Ends with the turns of the chat; null: none runs. */
    answering(chat: string): Promise<unknown> | null;
    between(chat: string, write: () => Promise<void>): Promise<void>;
    noteReads(chat: string, reads: { readonly private: boolean; readonly foreign: readonly string[] }): Promise<void>;
  };
  readonly books: Pick<NewsBooks, 'list' | 'keys' | 'set'>;
  /** Drey's own words where the plugin's are held back. */
  readonly sentence: (why: AbilityNewsSaid['why']) => string;
  readonly told: (news: NewsTold) => void;
  /** Runs the answer she gives by herself once what he ordered is back. */
  readonly answer: OwnAnswersDeps['run'];
  /** The words of a report's step in it. */
  readonly reportTitle: (thing: string) => string;
  readonly log: (message: string) => void;
  readonly now?: () => Date;
}

const HELD_BACK = { text: null, private: false, foreign: [] } as const;
const placeOf = ({ workspaceId, vaultId }: Home): string => workspaceId ?? vaultId;
const bookOf = (home: Home, ability: string): string => JSON.stringify([placeOf(home), ability]);

function groupedBy<K>(items: readonly Item[], keyOf: (item: Item) => K): ReadonlyMap<K, readonly Item[]> {
  const groups = new Map<K, Item[]>();
  items.forEach((item) => groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]));
  return groups;
}

/** The chat an entry goes into, `chats` with the newest first; null: a new one of the day. */
function chatFor(item: Item, chats: readonly ConversationMeta[], day: string): string | null {
  const own = chats.find(({ id }) => id === item.asked) ?? chats.find(({ about }) => about === keyOfThing(item));
  return (own ?? chats.find(({ id, about, document }) => about === undefined && document === undefined && dayOfChat(id) === day))?.id ?? null;
}

export class PluginNews {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> = Promise.resolve();
  private readonly typed = new Map<string | null, number>();
  private readonly ending = new AbortController();

  private readonly askedIn: AskedIn;
  private readonly own: OwnAnswers;

  constructor(private readonly deps: PluginNewsDeps) {
    this.askedIn = new AskedIn({ list: (key) => deps.books.list('asked', key), set: (key, list) => this.keep('asked', key, list) });
    this.own = new OwnAnswers({
      books: { list: (key) => deps.books.list('orders', key), set: (key, list) => this.keep('orders', key, list) },
      abilities: deps.abilities,
      store: deps.store,
      mayReadPrivate: (chat) => deps.turns.mayReadPrivate(chat),
      free: (chat) => this.free(chat),
      between: (chat, write) => deps.turns.between(chat, write),
      run: deps.answer,
      told: (chat) => this.stands(chat),
      again: this.look,
      title: deps.reportTitle,
      signal: this.ending.signal,
      log: deps.log,
    });
  }

  /** Something may be new. */
  readonly look = (): void => this.lookIn(TOGETHER_MS);

  /** He wrote in the message field of the chat; null: of one that has no note yet, or whose first answer is on its way. */
  typing(chat: string | null): void {
    this.typed.set(chat, this.now().getTime());
  }

  async unread(): Promise<readonly string[]> {
    const home = await this.deps.home();
    return home === null ? [] : this.deps.books.list('unread', home.vaultId);
  }

  async seen(chat: string): Promise<void> {
    const home = await this.deps.home();
    const unread = home === null ? [] : await this.deps.books.list('unread', home.vaultId);
    if (home !== null && unread.includes(chat)) {
      await this.keep('unread', home.vaultId, unread.filter((one) => one !== chat));
    }
  }

  /** A call that ran in the chat brings him an answer later: it is said there. `order`: his hand set it to work, so she answers him over all of it. */
  asked(chat: string, { ability, reports = [] }: Pick<AbilityDone, 'ability' | 'reports'>, order: OrderedBy | null = null): void {
    if (reports.length === 0) {
      return;
    }
    this.queue('where he asked is not known later', async () => {
      const home = await this.deps.home();
      if (home !== null) {
        await this.askedIn.note(bookOf(home, ability), chat, reports);
        if (order !== null) {
          await this.own.note(placeOf(home), chat, order, { ability, ids: reports });
        }
        this.look(); // the answer may be there already
      }
    });
  }

  /** He took a question and all after it out of the chat. What was said there and still waits is said again. */
  cut(chat: string): void {
    this.queue('what went out of a chat is not said again', () => this.forget(chat));
  }

  private queue(failed: string, work: () => Promise<void>): void {
    this.running = this.running.then(work).catch((error: unknown) => (this.ending.signal.aborted ? undefined : this.deps.log(`${failed}: ${String(error)}`)));
  }

  stop(): void {
    this.ending.abort();
    clearTimeout(this.timer ?? undefined);
  }

  /** Resolves once what was due is said and answered. */
  async idle(): Promise<void> {
    await this.running;
    await this.own.idle();
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private async forget(chat: string): Promise<void> {
    const { books, store } = this.deps;
    const home = await this.deps.home();
    if (home === null) {
      return;
    }
    const { turns } = await store.read(chat);
    const stands = (told: Told): boolean => told.chat !== chat || turns.some(({ at, meta }) => meta.news !== undefined && at === told.at);
    for (const book of await books.keys('told')) {
      const entries = partsOf(book)[0] === placeOf(home) ? await books.list('told', book) : [];
      const left = entries.filter((entry) => stands(toldOf(entry)));
      if (left.length < entries.length) {
        await this.keep('told', book, left);
        this.look();
      }
    }
  }

  private lookIn(ms: number): void {
    if (this.ending.signal.aborted) {
      return;
    }
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.queue('what the plugins have to say was not said', () => this.pass());
    }, ms);
  }

  private async pass(): Promise<void> {
    const home = this.deps.enabled() ? await this.deps.home() : null;
    if (home !== null) {
      await this.speak(home);
      await this.own.look({ key: placeOf(home), vaultIds: home.vaultIds, workspaceId: home.workspaceId });
    }
  }

  private async speak(home: Home): Promise<void> {
    const may = await this.deps.turns.mayReadPrivate(null);
    const due = await this.due(home, may);
    if (due.length === 0 || this.ending.signal.aborted) {
      return;
    }
    const chats = await this.deps.store.list();
    const now = await this.deps.home();
    if (now === null || now.vaultId !== home.vaultId || now.workspaceId !== home.workspaceId) {
      this.look(); // the chats are those of another place by now
      return;
    }
    const day = formatDateTime(this.now()).slice(0, 10);
    const byChat = groupedBy(due, (item) => chatFor(item, chats, day));
    for (const [chat, items] of byChat) {
      const reader = chat === null ? may : await this.deps.turns.mayReadPrivate(chat);
      const judged = reader === may ? items : await this.judgedFor(home, items, reader);
      if (this.free(chat)) {
        await this.say(home, { chat, reader, day: chats.find(({ id }) => id === chat)?.about === undefined, known: chats.map(({ id }) => id) }, judged);
      }
    }
  }

  private read({ workspaceId, vaultIds }: Home, mayReadPrivate: boolean): Promise<readonly AbilityNewsList[]> {
    return this.deps.abilities.news({ workspaceId, vaultIds, mayReadPrivate, signal: this.ending.signal });
  }

  /** The items as the model of another chat may have them. One that is not listed for it is held back. */
  private async judgedFor(home: Home, items: readonly Item[], reader: boolean): Promise<readonly Item[]> {
    const lists = await this.read(home, reader);
    return items.map((item) => {
      const news = lists.find(({ ability }) => ability === item.ability)?.news ?? [];
      const found = news.find((one): one is AbilityNewsSaid => !('unknown' in one) && occasionOf(one) === occasionOf(item));
      return { ...item, ...(found ?? (reader ? {} : HELD_BACK)) };
    });
  }

  /** What was not said yet. What is off the list by now is forgotten, so it is said again when it comes back; of a thing the plugin does not know yet, nothing changes. */
  private async due(home: Home, may: boolean): Promise<readonly Item[]> {
    const { books } = this.deps;
    const lists = await this.read(home, may);
    const due: Item[] = [];
    for (const { ability, news } of lists) {
      if (news === null) {
        continue;
      }
      const book = bookOf(home, ability);
      const told = await books.list('told', book);
      const unknown = new Set<unknown>(news.flatMap((item) => ('unknown' in item ? [item.id] : [])));
      const listed = new Map(news.flatMap((item) => ('unknown' in item || unknown.has(item.id) ? [] : [[occasionOf(item), item] as const])));
      const still = told.filter((entry) => listed.has(toldOf(entry).occasion) || unknown.has(thingOfTold(toldOf(entry))));
      if (still.length < told.length) {
        await this.keep('told', book, still);
      }
      const said = new Set(still.map((entry) => toldOf(entry).occasion));
      const asked = await this.askedIn.of(book, (id, occasion) => listed.has(occasion) || unknown.has(id));
      due.push(
        ...[...listed].flatMap(([occasion, item]): Item[] => {
          const chat = asked.get(item.id);
          return said.has(occasion) || (chat === undefined && (item.why === 'done' || !this.deps.speaksUp())) ? [] : [{ ...item, ability, ...(chat === undefined ? {} : { asked: chat }) }];
        }),
      );
    }
    return due;
  }

  /** Otherwise the chat is looked at again once it is. Nobody knows yet which one a chat without a note becomes, so what he writes there holds each. */
  private free(chat: string | null): boolean {
    const answering = chat === null ? null : this.deps.turns.answering(chat);
    if (answering !== null) {
      void answering.catch(() => undefined).then(() => this.look());
      return false;
    }
    const rest = Math.max(this.typed.get(chat) ?? 0, this.typed.get(null) ?? 0) + TYPING_MS - this.now().getTime();
    if (rest > 0) {
      this.lookIn(rest);
      return false;
    }
    this.typed.delete(chat);
    return true;
  }

  private async say(home: Home, to: { readonly chat: string | null; readonly reader: boolean; readonly day: boolean; readonly known: readonly string[] }, items: readonly Item[]): Promise<void> {
    const { store, turns, sentence, log } = this.deps;
    const words = (item: Item): string => item.text ?? sentence(item.why);
    const first = items[0]!;
    let at = '';
    try {
      const into = to.chat ?? (await store.create({ text: first.private ? sentence(first.why) : words(first), ...this.deps.newChat() }));
      await turns.between(into, async () => {
        if ((await turns.mayReadPrivate(into)) !== to.reader) {
          return; // a turn before this gave the chat another model
        }
        const reads = { private: items.some((item) => item.private), foreign: [...new Set(items.flatMap(({ foreign }) => foreign))] };
        if (reads.private || reads.foreign.length > 0) {
          await turns.noteReads(into, reads);
        }
        const news = items.map(({ ability, id, why, text, foreign }): ChatNewsMeta => ({ ability, id, why, ...(text === null ? { closed: true } : {}), ...(foreign.length > 0 ? { foreign } : {}) }));
        at = formatDateTime(this.now());
        await store.append(into, { role: 'assistant', at, meta: { news }, text: newsText(items.map(words)), attachments: [], tool: [], context: [], contextStatus: null, start: 0 });
      });
      if (at === '') {
        this.look();
        return;
      }
      for (const [ability, said] of groupedBy(items, (item) => item.ability)) {
        const book = bookOf(home, ability);
        await this.keep('told', book, [...(await this.deps.books.list('told', book)), ...said.map((item) => toldEntry(item, into, at))]);
        await this.askedIn.said(book, said.filter(({ why }) => why === 'done').map((item) => [item.id, occasionOf(item)]));
      }
      await this.unseen(home, into, to.known);
      this.deps.told({ chat: into, day: to.day });
    } catch (error) {
      log(`what a plugin has to say was not written into the chat: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Her answer stands in the chat. */
  private async stands(chat: string): Promise<void> {
    const home = await this.deps.home();
    const known = (await this.deps.store.list()).map(({ id }) => id);
    if (home !== null && known.includes(chat)) {
      await this.unseen(home, chat, known);
    }
    this.deps.told({ chat, day: false });
  }

  private async unseen(home: Home, chat: string, known: readonly string[]): Promise<void> {
    const unread = await this.deps.books.list('unread', home.vaultId);
    await this.keep('unread', home.vaultId, [...unread.filter((one) => one !== chat && known.includes(one)), chat]);
  }

  /** It holds for this session also where the file did not take it. */
  private keep(...entry: Parameters<NewsBooks['set']>): Promise<void> {
    return this.deps.books.set(...entry).catch((error: unknown) => this.deps.log(`what was said was not kept: ${String(error)}`));
  }
}
