/** A chat as a page outside Drey shows it (ADR-0215): words, what abilities did, their things and cards. No reasoning, and no step of another tool, which could name a note. */
import { createHash } from 'node:crypto';
import { thingOfKey, type ConversationMeta, type ThingRef } from '../../../shared/conversation';
import type { AbilityAsk, AbilityThing, OwnerChat, OwnerChatCard, OwnerChatFileRef, OwnerChatRow, OwnerChatTurn } from '../../../shared/plugin-api';
import { seenOf } from '../shared/ability-card.js';
import type { ChatCardEntry, ChatNoteTurn } from '../shared/chat-note.js';
import { askingIn } from './away-message';

/** All the card says, as a mark a page can hand back: the call's input stays here. */
export const markOf = (ask: AbilityAsk): string => createHash('sha256').update(seenOf(ask)).digest('hex');

export function awayChat({ id, title, updated, about, document }: ConversationMeta, now: { readonly unread: boolean; readonly running: boolean }): OwnerChat {
  const thing = about === undefined ? null : thingOfKey(about);
  return { id, title, updated, ...(thing === null ? {} : { about: thing }), ...(document === undefined ? {} : { ofNote: true as const }), ...now };
}

export interface AwayViewPorts {
  /** Whether the card may be pressed on such a page. */
  readonly pressed: (ask: AbilityAsk) => boolean;
  /** The thing as it is now; null: it is gone. */
  readonly thing: (thing: ThingRef) => Promise<AbilityThing | null>;
  /** The files of each turn the page may open. */
  readonly files: (turns: readonly ChatNoteTurn[]) => Promise<readonly (readonly OwnerChatFileRef[])[]>;
}

export async function awayTurns(turns: readonly ChatNoteTurn[], ports: AwayViewPorts): Promise<readonly OwnerChatTurn[]> {
  const asking = askingIn(turns);
  const read = new Map<string, Promise<AbilityThing | null>>();
  const thing = (ref: ThingRef): Promise<AbilityThing | null> => {
    const key = JSON.stringify([ref.ability, ref.id]);
    const answer = read.get(key) ?? ports.thing(ref).catch(() => null);
    read.set(key, answer);
    return answer;
  };
  const files = await ports.files(turns);
  return Promise.all(turns.map(async (turn, at): Promise<OwnerChatTurn> => {
    const pictures = turn.attachments.filter(({ kind }) => kind === 'image').length;
    const questions = turn === asking ? (turn.meta.questions ?? []) : [];
    return {
      by: turn.role === 'user' ? 'owner' : turn.meta.news !== undefined ? 'said' : 'assistant',
      at: turn.at,
      ...(turn.meta.profile === undefined ? {} : { profile: turn.meta.profile }),
      text: turn.text,
      ...(pictures === 0 ? {} : { pictures }),
      ...(files[at]!.length === 0 ? {} : { files: files[at]! }),
      rows: await rowsOf(turn, thing),
      cards: turn.tool.flatMap((entry) => (entry.kind === 'card' ? [cardOf(entry, ports)] : [])),
      ...(questions.length === 0 ? {} : { questions: questions.map(({ q, options }) => ({ text: q, options })) }),
      ...(turn.tool.some((entry) => (entry.kind === 'report' || entry.kind === 'memory') && entry.state === 'open') ? { atDesk: true as const } : {}),
      ...(turn.meta.brokeOff === undefined && turn.meta.truncated !== true ? {} : { brokeOff: true as const }),
    };
  }));
}

function cardOf({ ask, state }: ChatCardEntry, { pressed }: AwayViewPorts): OwnerChatCard {
  const { id, title, text, button } = ask;
  return { id, title, ...(text === undefined ? {} : { text }), ...(button === undefined ? {} : { button }), state, press: state === 'open' && pressed(ask), seen: markOf(ask) };
}

/** What the abilities did in the turn, then each thing they showed or it reports of, once. */
async function rowsOf({ tool, meta }: ChatNoteTurn, read: (thing: ThingRef) => Promise<AbilityThing | null>): Promise<readonly OwnerChatRow[]> {
  const steps = tool.flatMap((entry): OwnerChatRow[] => (entry.kind === 'call' && entry.done !== undefined ? [{ kind: 'step', title: entry.done.title, ...(entry.done.brief === undefined ? {} : { brief: entry.done.brief }) }] : []));
  const shown = tool.flatMap((entry) => ((entry.kind === 'call' || entry.kind === 'card') && entry.done !== undefined ? (entry.done.shows ?? []).map((id) => ({ ability: entry.done!.ability, id })) : []));
  const things = new Map([...shown, ...(meta.news ?? []).map(({ ability, id }) => ({ ability, id }))].map((thing) => [JSON.stringify(thing), thing]));
  const rows = await Promise.all([...things.values()].map(async (thing): Promise<OwnerChatRow[]> => {
    const now = await read(thing);
    return now === null ? [] : [{ kind: 'thing', thing, title: now.title, ...(now.state === undefined ? {} : { state: now.state }) }];
  }));
  return [...steps, ...rows.flat()];
}
