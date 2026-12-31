/**
 * The owner's click on the card of a call that waits (ADR-0204). The input is the one in the chat's note, never one the
 * window sent. The note says that the call runs before it does, and what the call read is recorded with the chat before
 * its answer is. A card that ran when Drey ended says that it may have been done; it never runs again.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import type { AbilityDone, AbilityPressed, FilingReads, PluginAbilities } from '../../../shared/plugin-api';
import { ABILITY_IPC, seenOf, type CardPressed, type CardRef, type PressRef, type TabRef, type ThingRef } from '../shared/ability-card.js';
import { findCard, type ChatCardEntry, type ChatNoteView } from '../shared/chat-note.js';
import type { OrderedBy } from './own-answers';

export interface AbilityCardsDeps {
  readonly store: Pick<ChatNoteStore, 'read' | 'setCard'>;
  readonly abilities: Pick<PluginAbilities, 'press'>;
  /** What the chat read, and whether its connection may read *Private* folders (`ChatEngine.readsOf`). */
  readonly readsOf: (chat: string, view: ChatNoteView) => Promise<FilingReads>;
  /** Records with the chat what was read; rejects where that cannot be written. */
  readonly noteReads: (chat: string, reads: { readonly private: boolean; readonly foreign: readonly string[] }) => Promise<void>;
  /** The call of a card ran. */
  readonly ran: (chat: string, done: AbilityDone, order: OrderedBy) => void;
  /** A card got another state: a window that shows it reads it again. */
  readonly changed: () => void;
  readonly log: (message: string) => void;
}

const NOT_KEPT = 'The call ran. Its answer is not here, because this chat could not record what it read.';

export class AbilityCards {
  private readonly running = new Map<string, AbortController>();

  constructor(private readonly deps: AbilityCardsDeps) {}

  /** Whether the call of the card runs now. One that does not, and stands as if it did, is settled: it may have been done. */
  async look({ chat, id }: CardRef): Promise<boolean> {
    if (this.running.has(keyOf({ chat, id }))) {
      return true;
    }
    const card = findCard((await this.deps.store.read(chat)).turns, id);
    if (card?.state === 'running' && !this.running.has(keyOf({ chat, id }))) {
      await this.deps.store.setCard(chat, { ...card, state: 'unsure' }, 'running');
    }
    return this.running.has(keyOf({ chat, id }));
  }

  /** `away`: he pressed it on a page outside Drey. */
  async press({ seen, ...ref }: PressRef, away = false): Promise<CardPressed> {
    const key = keyOf(ref);
    if (this.running.has(key)) {
      return { kind: 'gone' };
    }
    const stop = new AbortController();
    this.running.set(key, stop);
    try {
      return await this.pressNow({ ...ref, seen }, stop.signal, away);
    } finally {
      this.running.delete(key);
      this.deps.changed();
    }
  }

  stop(ref: CardRef): void {
    this.running.get(keyOf(ref))?.abort();
  }

  /** `seen`: what the card showed; one that says something else by now is not put away. */
  async discard({ chat, id, seen }: CardRef & { readonly seen?: string }): Promise<boolean> {
    const card = this.running.has(keyOf({ chat, id })) ? null : findCard((await this.deps.store.read(chat)).turns, id);
    return card !== null && (seen === undefined || seenOf(card.ask) === seen) && this.deps.store.setCard(chat, { ...card, state: 'declined' }, 'open');
  }

  private async pressNow({ chat, id, seen }: PressRef, signal: AbortSignal, away: boolean): Promise<CardPressed> {
    const view = await this.deps.store.read(chat);
    const card = findCard(view.turns, id);
    if (card?.state !== 'open') {
      return { kind: 'gone' };
    }
    if (seenOf(card.ask) !== seen) {
      return { kind: 'changed' };
    }
    const { mayReadPrivate, private: isPrivate } = await this.deps.readsOf(chat, view);
    let started: boolean | null = null;
    const starting = async (): Promise<void> => {
      started = await this.deps.store.setCard(chat, { ...card, state: 'running' }, 'open');
      if (!started) {
        throw new Error('the card was settled meanwhile'); // i18n-ignore: caught below
      }
    };
    // Nothing ran, though the note says so already: the card waits again.
    const reopen = async (): Promise<void> => {
      if (started === true) {
        await this.write(chat, { ...card, state: 'open' });
      }
    };
    const pressed = await this.deps.abilities.press({ ask: card.ask, mayReadPrivate, private: isPrivate, ...(away ? { away: true as const } : {}), signal, starting }).catch(async (error: unknown) => {
      await reopen();
      if (started === false || signal.aborted) {
        return null;
      }
      throw error;
    });
    if (pressed?.kind === 'refused') {
      await reopen();
    }
    return pressed === null ? { kind: 'gone' } : this.settle(chat, card, { pressed, order: { at: askedAbove(view, id), ...(away ? { away: true as const } : {}) } });
  }

  private async settle(chat: string, card: ChatCardEntry, { pressed, order }: { readonly pressed: AbilityPressed; readonly order: OrderedBy }): Promise<CardPressed> {
    switch (pressed.kind) {
      case 'refused':
        return pressed;
      case 'changed':
        await this.deps.noteReads(chat, pressed);
        return { kind: (await this.deps.store.setCard(chat, { ...card, ask: pressed.ask }, 'open')) ? 'changed' : 'gone' };
      case 'unsure':
        await this.write(chat, { ...card, state: 'unsure' });
        return { kind: 'settled' };
      case 'done': {
        const { reports: _reports, ...done } = pressed.done;
        this.deps.ran(chat, pressed.done, order);
        const kept = await this.deps.noteReads(chat, pressed).then(
          () => ({ answer: pressed.text, done }),
          (error: unknown) => {
            this.deps.log(`chat ${chat}: what "${card.ask.tool}" read was not recorded: ${String(error)}`);
            return { answer: NOT_KEPT };
          },
        );
        await this.write(chat, { ...card, state: pressed.failed ? 'failed' : 'done', ...kept });
        return { kind: 'settled' };
      }
    }
  }

  /** A note that does not take it goes on saying that the call runs, which reads as *may have been done* from now on. */
  private async write(chat: string, card: ChatCardEntry): Promise<void> {
    const written = await this.deps.store.setCard(chat, card, 'running').catch((error: unknown) => {
      this.deps.log(`chat ${chat}: ${String(error)}`);
      return false;
    });
    if (!written) {
      this.deps.log(`chat ${chat}: its note does not say what came of "${card.ask.tool}"`);
    }
  }
}

/** When he sent the message above the card: what he starts there belongs to it. */
function askedAbove({ turns }: ChatNoteView, card: string): string {
  const under = turns.findIndex(({ tool }) => tool.some((entry) => entry.kind === 'card' && entry.ask.id === card));
  return turns.slice(0, under).filter(({ role }) => role === 'user').at(-1)?.at ?? '';
}

const keyOf = ({ chat, id }: CardRef): string => JSON.stringify([chat, id]);

/** The window's calls, each with the shape it must have; anything else rejects. */
export function handleAbilities(handle: (channel: string, run: (payload: unknown, windowId: number) => unknown) => void, cards: AbilityCards, abilities: Pick<PluginAbilities, 'thing' | 'openThing' | 'thingOfTab'>): void {
  handle(ABILITY_IPC.look, (payload) => cards.look(cardOf(payload)));
  handle(ABILITY_IPC.press, (payload) => cards.press(pressOf(payload)));
  handle(ABILITY_IPC.stop, (payload) => cards.stop(cardOf(payload)));
  handle(ABILITY_IPC.discard, (payload) => cards.discard(cardOf(payload)));
  handle(ABILITY_IPC.thing, (payload) => {
    const { ability, id } = thingOf(payload);
    return abilities.thing(ability, id);
  });
  handle(ABILITY_IPC.ofTab, (payload) => {
    const { key, vaultId } = (payload ?? {}) as Partial<TabRef>;
    return typeof key === 'string' ? abilities.thingOfTab(key, typeof vaultId === 'string' ? vaultId : undefined) : null;
  });
  handle(ABILITY_IPC.openThing, (payload, windowId) => {
    const { ability, id } = thingOf(payload);
    abilities.openThing(ability, id, windowId);
  });
}

function cardOf(payload: unknown): CardRef {
  const { chat, id } = (payload ?? {}) as Partial<Record<keyof CardRef, unknown>>;
  if (typeof chat !== 'string' || typeof id !== 'string') {
    throw new Error('a card is named by its chat and its call'); // i18n-ignore: a fault of the caller
  }
  return { chat, id };
}

function pressOf(payload: unknown): PressRef {
  const { seen } = (payload ?? {}) as { readonly seen?: unknown };
  if (typeof seen !== 'string') {
    throw new Error('a click says what the card showed'); // i18n-ignore: a fault of the caller
  }
  return { ...cardOf(payload), seen };
}

function thingOf(payload: unknown): ThingRef {
  const { ability, id } = (payload ?? {}) as Partial<Record<keyof ThingRef, unknown>>;
  if (typeof ability !== 'string' || typeof id !== 'string') {
    throw new Error('a thing is named by its ability and its id'); // i18n-ignore: a fault of the caller
  }
  return { ability, id };
}
