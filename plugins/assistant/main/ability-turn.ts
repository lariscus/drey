/**
 * What the abilities of other plugins do in one answer (ADR-0204), for its record in the chat's note: beside each call
 * that ran what the plugin said of it, and a card for each that waits. The calls of an answer run one after another, so
 * the host's word is of the one that runs.
 */
import type { AbilityAsk, AbilityConversation, AbilityDone, AbilityState } from '../../../shared/plugin-api';
import { GUIDE_READ_TOOL, guideAsked } from '../../../shared/guides';
import type { ChatCardEntry, ChatNoteAttachment, ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import { thingNamed, wordsFrom } from '../shared/told-words.js';

/** What `element-note.ts` names the text of an element the owner pointed at; Drey keeps no other record of it. */
const ELEMENT_FILE = /(^|\/)page-element(-\d+)?\.md$/i;

/** Whether the owner pointed at an element of a web page in this chat. */
export const pointedAt = (turns: readonly Pick<ChatNoteTurn, 'attachments'>[], now: readonly ChatNoteAttachment[]): boolean =>
  [...turns.flatMap(({ attachments }) => attachments), ...now].some(({ kind, path }) => kind === 'note' && ELEMENT_FILE.test(path));

/** The guides the model read in earlier answers. */
export function guidesReadIn(turns: readonly Pick<ChatNoteTurn, 'tool'>[]): readonly string[] {
  return turns.flatMap(({ tool }) =>
    tool.flatMap((entry) => {
      if (entry.kind !== 'call' || entry.name !== GUIDE_READ_TOOL) {
        return [];
      }
      const read = tool.some((one) => one.kind === 'result' && one.id === entry.id && !one.content.startsWith('Error:'));
      return read ? [guideAsked(typeof entry.arguments === 'string' ? entry.arguments : JSON.stringify(entry.arguments ?? {}))] : [];
    }),
  );
}

export class AbilityTurn implements AbilityConversation {
  private running = '';
  private readonly calls = new Map<string, AbilityDone>();
  private readonly asks: AbilityAsk[] = [];

  constructor(
    readonly guidesRead: readonly string[],
    readonly pointed: boolean,
    /** Told of each call that ran. */
    private readonly ran: (done: AbilityDone) => void = () => undefined,
  ) {}

  started(call: { readonly id: string; readonly name: string }): void {
    this.running = keyOf(call);
  }

  readonly onAsk = (ask: AbilityAsk): void => void this.asks.push(ask);

  /** A model may give two calls one id: then both hold the files of both. */
  readonly onDone = (ran: AbilityDone): void => {
    this.ran(ran);
    const { reports: _reports, ...done } = ran;
    const before = this.calls.get(this.running);
    this.calls.set(this.running, before === undefined ? done : { ...done, files: [...before.files, ...done.files] });
  };

  /** The entries, each call with what its plugin said of it. */
  kept(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
    return entries.map((entry) => {
      const done = entry.kind === 'call' ? this.calls.get(keyOf(entry)) : undefined;
      return done === undefined ? entry : { ...entry, done };
    });
  }

  cards(): readonly ChatCardEntry[] {
    return this.asks.map((ask) => ({ kind: 'card', ask, state: 'open' }));
  }
}

const keyOf = ({ id, name }: { readonly id: string; readonly name: string }): string => `${id}\u0000${name}`;

/** A thing the message carries, with what its plugin says of it. */
export interface ToldThing {
  readonly id: string;
  readonly said: AbilityState;
}

const NOT_READ = 'could not be read now.';
const wordsOf = ({ text, foreign }: AbilityState): string => (text === null ? NOT_READ : wordsFrom(text, foreign));

/** What the message is about, by the ids the tools of the ability take, which can say something too: one held back has none; `''`: nothing. Prompt text. */
export function thingsBlock(told: readonly ToldThing[]): string {
  const lines = told.map(({ id, said }) => `${thingNamed(said.ability, said.closed === true ? null : id)}${said.text === '' ? '' : `: ${wordsOf(said)}`}`);
  return lines.length === 0 ? '' : `\n\nWhat this message is about, as it is now:\n${lines.join('\n')}`;
}

/** How things stand with the abilities, for one message; `''`: nothing to say. Prompt text. */
export function statesBlock(states: readonly AbilityState[]): string {
  const lines = states.map((state) => `${state.ability}: ${wordsOf(state)}`);
  return lines.length === 0 ? '' : `\n\nHow things stand now:\n${lines.join('\n')}`;
}
