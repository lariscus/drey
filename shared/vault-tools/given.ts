/**
 * The texts one request gave its model (ADR-0071): the attached note, what `vault_read` answered, what the model
 * itself wrote. A passage a model names is looked up there, and a whole note is only replaced by one that has seen it.
 */
import { takeBack } from '../change-steps';
import type { CurrentText } from './current-text';

interface Given {
  readonly text: string;
  /** The last line of the stretch from the first line on that was given. */
  readonly seenTo: number;
  /** It stands in the message or in the model's own call, so it stays when the answer of a read is cleared. */
  readonly stands: boolean;
}

const lineCount = (text: string): number => text.split('\n').length;

export class GivenTexts {
  private readonly texts = new Map<string, Given>();
  /** Which text a read answered with, by how the call named it. */
  private readonly reads = new Map<string, string>();

  /** The text as a whole: the attached note, the model's own version. */
  whole(vaultId: string, path: string, text: string): void {
    this.texts.set(keyOf(vaultId, path), { text, seenTo: lineCount(text), stands: true });
  }

  /** Lines `from` to `to` of a text; parts of one unchanged text add up. */
  part(vaultId: string, path: string, text: string, from: number, to: number): void {
    const before = this.texts.get(keyOf(vaultId, path));
    const seen = before?.text === text ? before.seenTo : 0;
    // The empty piece after the last line break is no line that is shown.
    const end = text.endsWith('\n') && to === lineCount(text) - 1 ? to + 1 : to;
    this.texts.set(keyOf(vaultId, path), { text, seenTo: from <= seen + 1 ? Math.max(seen, end) : seen, stands: before?.text === text && before.stands });
  }

  /** A read with `args` answers with this text. */
  asked(args: Readonly<Record<string, unknown>>, vaultId: string, path: string): void {
    this.reads.set(askedAs(args), keyOf(vaultId, path));
  }

  /** The answer of the read with `args` no longer goes to the model: unless the text also stands elsewhere, it was not given. */
  cleared(args: Readonly<Record<string, unknown>>): void {
    const key = this.reads.get(askedAs(args));
    if (key !== undefined && this.texts.get(key)?.stands === false) {
      this.texts.delete(key);
    }
  }

  /**
   * The model changed `before` into `after`: it knows its own words, and no more of the note than it did. What he typed
   * since it was given the text stays unknown to it.
   */
  changed(vaultId: string, path: string, before: string, after: string): void {
    const given = this.texts.get(keyOf(vaultId, path));
    if (given !== undefined) {
      // The model's own change, made to the text it has.
      const { text } = takeBack(given.text, { before: after, after: before });
      this.texts.set(keyOf(vaultId, path), { text, seenTo: seenAfter(given, text), stands: given.stands });
    }
  }

  text(vaultId: string, path: string): string | undefined {
    return this.texts.get(keyOf(vaultId, path))?.text;
  }

  /** Whether the model has seen all of the file as it is now; the date a save sets does not count. */
  knows(vaultId: string, path: string, file: CurrentText): boolean {
    const given = this.texts.get(keyOf(vaultId, path));
    return given !== undefined && given.seenTo >= lineCount(given.text) && undated(given.text) === undated(file.text);
  }
}

const keyOf = (vaultId: string, path: string): string => `${vaultId}\n${path}`;

const askedAs = ({ path, vault }: Readonly<Record<string, unknown>>): string => JSON.stringify([path, vault ?? null]);

/** The last line that was given, in the text the change made: as many more or fewer as it added or removed above that line. */
function seenAfter({ text, seenTo }: Pick<Given, 'text' | 'seenTo'>, changed: string): number {
  const [old, now] = [text.split('\n'), changed.split('\n')];
  const shorter = Math.min(old.length, now.length);
  let above = 0;
  while (above < shorter && old[above] === now[above]) {
    above++;
  }
  let below = 0;
  while (below < shorter - above && old[old.length - 1 - below] === now[now.length - 1 - below]) {
    below++;
  }
  return seenTo >= old.length - below ? seenTo + now.length - old.length : Math.min(seenTo, above);
}

/** The text without the date a save sets. */
export function undated(text: string): string {
  const head = /^---\n[\s\S]*?\n---(\n|$)/.exec(text)?.[0] ?? '';
  return head.replace(/^updated:.*$/m, 'updated:') + text.slice(head.length);
}
