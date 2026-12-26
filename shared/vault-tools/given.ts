/**
 * The texts one request gave its model (ADR-0071): the attached note, what `vault_read` answered, what the model
 * itself wrote. A passage a model names is looked up there, and a whole note is only replaced by one that has seen it.
 */
import type { CurrentText } from './current-text';

interface Given {
  readonly text: string;
  /** The last line of the stretch from the first line on that was given. */
  readonly seenTo: number;
}

const lineCount = (text: string): number => text.split('\n').length;

export class GivenTexts {
  private readonly texts = new Map<string, Given>();

  /** The text as a whole: the attached note, the model's own version. */
  whole(vaultId: string, path: string, text: string): void {
    this.texts.set(keyOf(vaultId, path), { text, seenTo: lineCount(text) });
  }

  /** Lines `from` to `to` of a text; parts of one unchanged text add up. */
  part(vaultId: string, path: string, text: string, from: number, to: number): void {
    const before = this.texts.get(keyOf(vaultId, path));
    const seen = before?.text === text ? before.seenTo : 0;
    // The empty piece after the last line break is no line that is shown.
    const end = text.endsWith('\n') && to === lineCount(text) - 1 ? to + 1 : to;
    this.texts.set(keyOf(vaultId, path), { text, seenTo: from <= seen + 1 ? Math.max(seen, end) : seen });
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

function undated(text: string): string {
  const head = /^---\n[\s\S]*?\n---(\n|$)/.exec(text)?.[0] ?? '';
  return head.replace(/^updated:.*$/m, 'updated:') + text.slice(head.length);
}
