/** The comments, footnotes and endnotes of a Word file: named where they belong, and the notes once more at the end. */
import { oneLine } from './word-pieces';
import type { XmlNode } from './xml';

const QUOTED_MAX = 80;

/** How the text of a comment or a note is read. */
export type ReadText = (note: XmlNode) => string;

export class WordNotes {
  /** The passages comments belong to, as far as they were read. */
  private readonly passages = new Map<string, string>();
  private readonly running = new Set<string>();
  private readonly said = new Set<string>();
  private readonly notes = new Map<string, number>();

  constructor(
    private readonly comments: ReadonlyMap<string, XmlNode>,
    private readonly texts: Readonly<Record<'footnoteReference' | 'endnoteReference', ReadonlyMap<string, XmlNode>>>,
    private readonly read: ReadText,
  ) {}

  begin(id: string): void {
    this.running.add(id);
  }

  end(id: string): void {
    this.running.delete(id);
  }

  heard(text: string): void {
    for (const id of this.running) {
      const before = this.passages.get(id) ?? '';
      if (before.length <= QUOTED_MAX) {
        this.passages.set(id, before + text);
      }
    }
  }

  /** `[comment by Anna Meier, 2026-12-30, on "the rent": Is that right?]`. */
  comment(id: string): string {
    const comment = this.comments.get(id);
    if (comment === undefined || this.said.has(id)) {
      return '';
    }
    this.said.add(id);
    // Its own words belong to no passage another comment is about.
    const running = [...this.running];
    this.running.clear();
    const text = this.read(comment);
    running.forEach((other) => this.running.add(other));
    const { author = '', date = '' } = comment.attributes;
    const passage = oneLine(this.passages.get(id) ?? '').replace(/"/g, "'");
    const on = passage === '' ? '' : `, on "${passage.length > QUOTED_MAX ? `${passage.slice(0, QUOTED_MAX)}…` : passage}"`;
    return ` [comment by ${oneLine(author) || 'someone'}${/^\d{4}-\d\d-\d\d/.test(date) ? `, ${date.slice(0, 10)}` : ''}${on}: ${text}]`;
  }

  note(kind: 'footnoteReference' | 'endnoteReference', id: string): string {
    const key = `${kind} ${id}`;
    const number = this.notes.get(key) ?? this.notes.size + 1;
    this.notes.set(key, number);
    return `[^${number}]`;
  }

  get commentCount(): number {
    return this.comments.size;
  }

  /** What stands at the end: the notes that were named, and the comments no passage names. */
  atEnd(): string[] {
    const lost = [...this.comments.keys()].filter((id) => !this.said.has(id)).map((id) => this.comment(id).trim());
    return [
      ...[...this.notes].map(([key, number]) => {
        const [kind, id] = key.split(' ') as ['footnoteReference' | 'endnoteReference', string];
        const note = this.texts[kind].get(id);
        return `[^${number}]: ${note === undefined ? '' : this.read(note)}`;
      }),
      ...lost,
    ];
  }
}
