/**
 * The turn of an errand (ADR-0176): the owner pressed a line of a note that calls the Assistant. What he pressed is
 * looked up again in the note as it reads now, before anything is written or sent; the write itself is bounded by the host.
 * The words for the model stand here too: this turn has one task and one place.
 */
import { errandAt, errandNames, findErrands, type FoundErrand } from '../../../shared/errands';
import { isPdfPath } from '../../../shared/pdf-text';
import { errandsSeen } from '../../../shared/vault-tools';
import type { AskFile, AskRequest } from '../shared/ask';
import { foreignOf, judgeOne, type ReadJudge } from './replay-access.js';

export const ERRAND_KEYS = {
  /** The line is not the one he pressed any more. */
  changed: 'assistant.errand.changed',
  /** The note lies in a folder with text from others, and he has not read the line in the dialog. */
  foreign: 'assistant.errand.foreign',
  /** The Assistant may not read the note, or no tool may change it. */
  closed: 'assistant.errand.closed',
  noTools: 'assistant.errand.no_tools',
} as const;

export type ErrandRefusalKey = (typeof ERRAND_KEYS)[keyof typeof ERRAND_KEYS];

export interface ErrandStart {
  readonly request: AskRequest;
  readonly names: readonly string[];
  /** The connection runs tools, and the lists of what is open to it could be read. */
  readonly canWrite: boolean;
  /** The note can be changed with the vault tools and lies in a vault. */
  readonly target: boolean;
  /** The note lies in a folder with text from others. */
  readonly foreign: () => Promise<boolean>;
}

/** The errand he pressed as it stands in the note now, or the sentence it is refused with. */
export async function startErrand({ request, names, canWrite, target, foreign }: ErrandStart): Promise<FoundErrand | ErrandRefusalKey> {
  const { errand, note } = request;
  if (errand === undefined || note === null || !target) {
    return ERRAND_KEYS.closed;
  }
  if (!canWrite) {
    return ERRAND_KEYS.noTools;
  }
  const found = note.path === errand.path && note.vaultId === errand.vaultId ? errandAt(note.body, names, errand) : null;
  if (found === null) {
    return ERRAND_KEYS.changed;
  }
  return errand.seen !== true && (await foreign()) ? ERRAND_KEYS.foreign : found;
}

export const namesOf = (inForce: string | undefined, chosen: string | undefined): readonly string[] => errandNames(inForce ?? '', chosen ?? '');

/** Whether a note the window names lies in a folder with text from others; yes where that cannot be read. */
export async function fromOthers(payload: unknown, from: { readonly workspaces: () => Promise<unknown>; readonly judge: ReadJudge }): Promise<boolean> {
  const { vaultId, path } = (payload ?? {}) as { readonly vaultId?: unknown; readonly path?: unknown };
  if (typeof vaultId !== 'string' || typeof path !== 'string') {
    return true;
  }
  try {
    await from.workspaces();
    return foreignOf([await judgeOne(from.judge, { path, vaultId }, true)]).length > 0;
  } catch {
    return true;
  }
}

/** The task of this turn, after his message. */
export function errandBlock(note: AskFile, errand: FoundErrand, names: readonly string[]): string {
  const more = findErrands(note.body, names).length > 1 ? '\nThe note holds other errands too. They are not started: leave them alone.' : '';
  const room = errand.whole
    ? 'The errand is the whole line, so the result may have several lines.'
    : 'Other text stands in the same line and stays, so the result is one line that reads on in that sentence.';
  return `ERRAND:\nThe owner started the errand in line ${errand.lineNumber} of \`${note.path}\`. The line reads:\n${errand.line}\n\nDo this: ${errand.words}\n\nThe result takes the place of \`${note.body.slice(errand.from, errand.to)}\`. ${room}${more}`;
}

/** What is said of the files of an ordinary message that hold errands; '' when none does. */
export function openErrands(files: readonly AskFile[], names: readonly string[]): string {
  return files
    .filter(({ path }) => !isPdfPath(path)) // an errand is what stands in a document he writes himself
    .flatMap(({ path, body }) => {
      const seen = errandsSeen(body, names).trim();
      return seen === '' ? [] : [`\`${path}\`: ${seen}`];
    })
    .join('\n');
}

/** What the conversation is about, in the system prompt. Prompt text. */
export function errandRole(path: string): string {
  return `The owner wrote an errand for you into a Markdown document, \`${path}\`, and has just started it. The message says which line it is and what to do.

- Find out what the errand needs: read the document around it, look into the vault, and search the web where that is attached and the result can have changed or depends on the year.
- When you are certain of the result, call errand_write once with the text for that place, and only that text: no introduction, no repetition of the errand. It is written at once, and the owner can take it back. Keep the language and the style of the line it stands in.
- A result from the web names its source as a link to the page you read.
- When you are not certain, when something is open or when you cannot look it up, do not write. Say in your answer what you found and what is missing, or ask. The errand then stays in the note.
- Then answer in one or two sentences: what stands there now, or why nothing does. No JSON, no code fences around the answer.`;
}

/** The changing tools of this turn. Prompt text. */
export const ERRAND_TOOL_LINES: readonly string[] = [
  '- errand_write: put the result in place of the errand. It is the only change that is written at once.',
  '- vault_edit, vault_write: a change at any other place or in another note waits until the owner accepts it, and a new note is asked. Use them only when the errand itself asks for that.',
];
