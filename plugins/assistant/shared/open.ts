/** What passes between the two halves of `open` (ADR-0224): what he asked to see, what became of it, and the line his chat shows. */
import type { DreyOpens } from '../../../shared/plugin-api/places';

export const OPEN_TOOL_NAME = 'open';

/** A call on its way to the window he wrote in: `id` is what the answer names. */
export interface OpenCall {
  readonly id: string;
  readonly kind: DreyOpens;
  readonly name: string;
  readonly heading?: string;
}

/** `title`: as the line names it. `noHeading`: the note has no such heading and stands at its top. `why`: for the model. */
export type OpenVerdict = { readonly ok: true; readonly title: string; readonly noHeading?: true } | { readonly ok: false; readonly why: string };

const OPENED = /^Opened (.+)\. The owner sees /;

/** The answer to the model. The chat's line is read from it, so the note holds nothing twice. */
export function openedText(title: string, noHeading: boolean): string {
  return `Opened ${title.replace(/\s+/g, ' ')}. The owner sees it, and a line in the chat says so.${noHeading ? ' The note has no such heading, so it stands at its top.' : ''}`;
}

/** What an answer of `open` brought up; null: nothing. */
export const openedIn = (answer: string): string | null => OPENED.exec(answer)?.[1] ?? null;
