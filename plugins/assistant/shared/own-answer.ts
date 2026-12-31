/**
 * The answer Pia gives by herself once all the agents he sent out with one message are back (ADR-0227): what it takes in,
 * and how the chat's note keeps it. The reports stand before the answer as steps, so each is shown, cut and judged like
 * what a tool answered. A model gets them as words of the app, for it called no tool to get them.
 */
import type { AbilityFile } from '../../../shared/plugin-api';
import type { ChatNoteTurn, ChatToolEntry } from './chat-note.js';
import { thingNamed, wordsFrom } from './told-words.js';

export interface BackReport {
  readonly ability: string;
  readonly id: string;
  /** The words of its step. */
  readonly title: string;
  readonly text: string;
  readonly private: boolean;
  readonly foreign: readonly string[];
  readonly files: readonly AbilityFile[];
}

export interface BackWork {
  /** The order it answers: the note keeps it (`back`), so nothing is answered twice. */
  readonly order: string;
  /** When he sent the message, as his turn says it; `''`: it is not known. */
  readonly asked: string;
  readonly reports: readonly BackReport[];
  /** How many more came back that the model of this chat may not read. */
  readonly heldBack: number;
}

/** No tool: the name under which the record of an answer keeps a report. */
const REPORT = 'agent_report';

/** The reports as the turn keeps them, `cut` as every answer of a tool. */
export function reportEntries(reports: readonly BackReport[], cut: (text: string) => string): ChatToolEntry[] {
  return reports.flatMap(({ ability, id: thing, title, text, foreign, files }, at): ChatToolEntry[] => {
    const id = `agent-report-${at}`;
    return [
      { kind: 'call', id, name: REPORT, arguments: { ability, id: thing }, done: { ability, title, files } },
      { kind: 'result', id, content: wordsFrom(cut(text), foreign).trim() },
    ];
  });
}

/** The entries of a turn that are such a report, by their place. */
export function reportsAt({ meta, tool }: Pick<ChatNoteTurn, 'meta' | 'tool'>): ReadonlySet<number> {
  const calls = new Set(meta.back === undefined ? [] : tool.flatMap((entry) => (entry.kind === 'call' && entry.name === REPORT ? [entry.id] : [])));
  return new Set(tool.flatMap((entry, at) => ((entry.kind === 'call' || entry.kind === 'result') && calls.has(entry.id) ? [at] : [])));
}

/** `leftOut`: what stands in place of a report that is closed to the reader. Prompt text. */
export function reportsText(entries: readonly ChatToolEntry[], leftOut: (at: number) => string | null = () => null, shown: (content: string) => string = (content) => content): string {
  return entries
    .flatMap((entry, at) => {
      const result = entry.kind === 'call' ? entries.find((one) => one.kind === 'result' && one.id === entry.id) : undefined;
      if (entry.kind !== 'call' || entry.name !== REPORT || result?.kind !== 'result') {
        return [];
      }
      const { ability, id } = (entry.arguments ?? {}) as { readonly ability?: unknown; readonly id?: unknown };
      const closed = leftOut(at);
      return [closed === null ? `REPORT (${thingNamed(String(ability), String(id))}):\n${shown(result.content)}` : `REPORT: ${closed}`];
    })
    .join('\n\n');
}

/** What stands before the answer when the chat is sent again. Prompt text. */
export const BACK_NOTE = 'Not from the owner: the agents he had sent out were back, and the app asked for the answer that follows.';

/** The message the answer is written to. Prompt text. */
export function backMessage({ asked, heldBack }: BackWork, reports: string): string {
  const of = asked === '' ? 'he had sent out' : `he had sent out with his message of ${asked.slice(0, 16).replace('T', ', ')}`;
  return [
    `Not from the owner: all agents ${of} are back, and the app asks you to answer him now. This is what came of each.`,
    ...(reports === '' ? [] : [reports]),
    ...(heldBack === 0 ? [] : [`${heldBack} more came back with something private that you may not read. Tell him that it is there and that he can open it himself.`]),
    'Answer what he asked with that message, from all of it together: first what it comes to, then where the reports disagree and what failed, is missing or waits for him. A short line about each stands in the chat already, so do not go through them one by one. What he wrote since has its own answer.',
    'You can look things up. Start further agents only where his question cannot be answered without them: when they are back, a line in the chat says it, and you are not called again. A change of a note waits until he asks for it here. Answer in the language of the conversation.',
  ].join('\n\n');
}
