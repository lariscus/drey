/**
 * Pia answers by herself once everything he ordered with one message has come back (ADR-0227). An order is what his own
 * message or his click set to work; what she starts in such an answer is none, so an answer never leads to another. Each
 * order is kept over a restart and is over when the answer stands in its chat, which names it: nothing is lost, and
 * nothing is answered twice.
 */
import { randomUUID } from 'node:crypto';
import type { ChatNoteStore } from '../../../shared/conversation';
import type { AbilityOutcome, AbilityRequest, PluginAbilities } from '../../../shared/plugin-api';
import { formatDateTime } from '../../../shared/timestamp';
import type { BackReport, BackWork } from '../shared/own-answer.js';
import { partsOf } from './told-news';

/** His message, by the time its turn has, or his click on a card under the answer to it. */
export interface OrderedBy {
  readonly at: string;
  /** He sent it from a page outside Drey: the answer reaches what that message did (ADR-0215). */
  readonly away?: true;
}

interface Order extends OrderedBy {
  readonly id: string;
  readonly chat: string;
  readonly things: readonly (readonly [ability: string, id: string])[];
}

/** Where the chats of a workspace are, and what a turn there reaches. */
export interface OrderPlace {
  readonly key: string;
  readonly vaultIds: readonly string[];
  readonly workspaceId: string | null;
}

/** How her answer ended. `stopped`: by him. `ended`: Drey or the plugin ends, and nothing was written. */
export type OwnEnd = { readonly kind: 'answered' | 'stopped' | 'ended' } | { readonly kind: 'failed'; readonly why: string };

export interface OwnAnswersDeps {
  readonly books: { list(key: string): Promise<readonly string[]>; set(key: string, list: readonly string[]): Promise<void> };
  readonly abilities: Pick<PluginAbilities, 'outcome' | 'thing'>;
  readonly store: Pick<ChatNoteStore, 'list' | 'read' | 'append'>;
  readonly mayReadPrivate: (chat: string) => Promise<boolean>;
  /** Whether nobody writes there and nothing is answered; else the place is looked at again. */
  readonly free: (chat: string) => boolean;
  readonly between: (chat: string, write: () => Promise<void>) => Promise<void>;
  readonly run: (chat: string, back: BackWork, turn: { readonly vaultIds: readonly string[]; readonly away: boolean }) => Promise<OwnEnd>;
  /** Something of hers stands in the chat that he has not seen. */
  readonly told: (chat: string) => Promise<void>;
  /** An order is over: another may wait for its chat. */
  readonly again: () => void;
  /** The words of a report's step. */
  readonly title: (thing: string) => string;
  readonly signal: AbortSignal;
  readonly log: (message: string) => void;
}

const entryOf = ({ id, chat, at, away, things }: Order): string => JSON.stringify([id, chat, at, away === true, things]);

/** The file may have been written by anybody. */
function orderOf(entry: string): readonly Order[] {
  const [id, chat, at, away, things] = partsOf(entry);
  const named = (Array.isArray(things) ? (things as unknown[]) : []).flatMap((one): [string, string][] => (Array.isArray(one) && typeof one[0] === 'string' && typeof one[1] === 'string' ? [[one[0], one[1]]] : []));
  return typeof id === 'string' && typeof chat === 'string' && typeof at === 'string' && named.length > 0 ? [{ id, chat, at, ...(away === true ? { away } : {}), things: named }] : [];
}

export class OwnAnswers {
  /** The orders being answered, by their chat. */
  private readonly running = new Map<string, { readonly order: string; readonly over: Promise<void> }>();

  private changing: Promise<void> = Promise.resolve();

  constructor(private readonly deps: OwnAnswersDeps) {}

  /** He set things of an ability to work. What belongs to one message is one order, until its answer begins. */
  async note(place: string, chat: string, by: OrderedBy, { ability, ids }: { readonly ability: string; readonly ids: readonly string[] }): Promise<void> {
    await this.change(place, (all) => {
      const open = all.find((order) => order.chat === chat && order.at === by.at && this.running.get(chat)?.order !== order.id);
      const things = [...(open?.things ?? []).filter(([of, id]) => of !== ability || !ids.includes(id)), ...ids.map((id) => [ability, id] as const)];
      return [...all.filter((order) => order !== open), { id: open?.id ?? randomUUID(), chat, ...by, things }];
    });
  }

  /** Begins each answer whose order is back. It is not waited for: what else she has to say goes on. */
  async look(place: OrderPlace): Promise<void> {
    const orders = await this.read(place.key);
    if (orders.length === 0) {
      return;
    }
    const chats = new Set((await this.deps.store.list()).map(({ id }) => id));
    for (const order of orders) {
      if (this.running.has(order.chat) || this.deps.signal.aborted) {
        continue;
      }
      const over = !chats.has(order.chat) || (await this.isOver(order));
      if (over === null) {
        continue;
      }
      if (over) {
        await this.forget(place.key, order.id);
        continue;
      }
      const back = await this.workOf(place, order);
      if (back !== null && this.deps.free(order.chat)) {
        const answered = this.answer(place, order, back).catch((error: unknown) => this.deps.log(`an answer she gives by herself was not written: ${String(error)}`));
        this.running.set(order.chat, { order: order.id, over: answered });
        void answered.finally(() => {
          this.running.delete(order.chat);
          this.deps.again();
        });
      }
    }
  }

  /** Resolves once every answer that began is over. */
  async idle(): Promise<void> {
    await Promise.all([...this.running.values()].map(({ over }) => over));
  }

  /** It has its answer, or he took the message out of the chat. Null: the chat cannot be read now. */
  private async isOver({ id, chat, at }: Order): Promise<boolean | null> {
    const view = await this.deps.store.read(chat).catch(() => null);
    const turns = view?.turns ?? [];
    return view === null ? null : turns.some(({ meta }) => meta.back === id) || (at !== '' && !turns.some((turn) => turn.role === 'user' && turn.at === at));
  }

  /** What came of all of it; null: something is still at work. */
  private async workOf({ vaultIds, workspaceId }: OrderPlace, order: Order): Promise<BackWork | null> {
    const { abilities, signal } = this.deps;
    const request: AbilityRequest = { workspaceId, vaultIds, mayReadPrivate: await this.deps.mayReadPrivate(order.chat), ...(order.away === true ? { away: true } : {}), signal };
    const outcomes: AbilityOutcome[] = [];
    for (const [ability, id] of order.things) {
      const outcome = await abilities.outcome(ability, id, request);
      if (outcome === null) {
        return null;
      }
      outcomes.push(outcome);
    }
    const reports = await Promise.all(outcomes.map(async ({ text, ...marks }, at): Promise<BackReport[]> => {
      const [ability, id] = order.things[at]!;
      return text === null ? [] : [{ ability, id, title: this.deps.title((await abilities.thing(ability, id))?.title ?? id), text, ...marks }];
    }));
    return { order: order.id, asked: order.at, reports: reports.flat(), heldBack: reports.filter((report) => report.length === 0).length };
  }

  private async answer(place: OrderPlace, order: Order, back: BackWork): Promise<void> {
    // With nothing she may read there is nothing to answer from: the lines in the chat say that they are there.
    if (back.reports.length > 0) {
      const end = await this.deps.run(order.chat, back, { vaultIds: place.vaultIds, away: order.away === true });
      if (end.kind === 'ended' || this.deps.signal.aborted) {
        return;
      }
      if (end.kind === 'failed') {
        await this.sayFailed(order, end.why);
      }
      if (end.kind !== 'stopped') {
        await this.deps.told(order.chat);
      }
    }
    await this.forget(place.key, order.id);
  }

  /** Nothing of the answer was written. *Continue* under this asks for it. */
  private sayFailed({ id, chat }: Order, why: string): Promise<void> {
    const at = formatDateTime(new Date());
    return this.deps.between(chat, () => this.deps.store.append(chat, { role: 'assistant', at, meta: { back: id, brokeOff: why }, text: '', attachments: [], tool: [], context: [], contextStatus: null, start: 0 }));
  }

  private forget(place: string, id: string): Promise<void> {
    return this.change(place, (all) => all.filter((order) => order.id !== id));
  }

  private async read(place: string): Promise<readonly Order[]> {
    return (await this.deps.books.list(place)).flatMap(orderOf);
  }

  /** One change after the other: an answer that ends must not take away what he orders meanwhile. */
  private change(place: string, edit: (orders: readonly Order[]) => readonly Order[]): Promise<void> {
    const changed = this.changing.then(async () => this.deps.books.set(place, edit(await this.read(place)).map(entryOf)));
    this.changing = changed.catch(() => undefined);
    return changed;
  }
}
