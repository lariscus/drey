/**
 * One MRSF sidecar (ADR-0113): read from YAML, changed comment by
 * comment, written back. Built on the `yaml` package's Document model, so a
 * write keeps what Drey does not change: unknown fields, other tools' `x_`
 * fields, YAML comments, scalar styles (MRSF §10.1) and the file's line
 * endings. The layout between them (indentation, blank lines inside a list
 * item, how a long line was folded) is the `yaml` package's own.
 */
import { Document, isMap, isSeq, parseDocument, YAMLMap, YAMLSeq } from 'yaml';
import { clampTexts, orderedFields, readComment, scalarString, TARGETING } from './mrsf-fields';
import { MRSF_MAJOR, MRSF_VERSION, type MrsfComment, type MrsfCommentPatch, type MrsfReadFailure } from './mrsf-types';
import { readingOf, updateOp, type SidecarOp } from './sidecar-op';

export type MrsfReadResult =
  | { readonly ok: true; readonly sidecar: MrsfSidecar }
  | ({ readonly ok: false } & MrsfReadFailure);

const STRINGIFY = { lineWidth: 0 } as const;

export class MrsfSidecar {
  private cache: readonly MrsfComment[] | null = null;
  /** What was changed since the last {@link takeOps}, in order. */
  private ops: SidecarOp[] = [];

  private constructor(
    private readonly doc: Document,
    private readonly eol: '\n' | '\r\n' = '\n',
  ) {}

  /** A new, empty sidecar for the note at `documentPath` (vault-relative). */
  static create(documentPath: string): MrsfSidecar {
    return new MrsfSidecar(new Document({ mrsf_version: MRSF_VERSION, document: documentPath, comments: [] }));
  }

  /** Reads a sidecar's YAML (or JSON, which is YAML). Another major version is refused (MRSF §5). */
  static parse(text: string): MrsfReadResult {
    const doc = parseDocument(text, { uniqueKeys: false });
    if (doc.errors.length > 0) {
      return { ok: false, reason: 'invalid', detail: doc.errors[0].message };
    }
    if (!isMap(doc.contents)) {
      return { ok: false, reason: 'invalid', detail: 'not a mapping' };
    }
    const version = doc.get('mrsf_version');
    if (typeof version !== 'string' && typeof version !== 'number') {
      return { ok: false, reason: 'invalid', detail: 'mrsf_version is missing' };
    }
    const major = Number.parseInt(String(version).split('.')[0] ?? '', 10);
    if (major !== MRSF_MAJOR) {
      return { ok: false, reason: 'version', version: String(version) };
    }
    const comments = doc.get('comments');
    if (comments !== undefined && comments !== null && !isSeq(comments)) {
      return { ok: false, reason: 'invalid', detail: 'comments is not a list' };
    }
    if (comments === undefined || comments === null) {
      doc.set('comments', new YAMLSeq());
    }
    return { ok: true, sidecar: new MrsfSidecar(doc, text.includes('\r\n') ? '\r\n' : '\n') };
  }

  /** The `document` field: the note's path as the sidecar names it. */
  get documentPath(): string {
    const value = this.doc.get('document');
    return typeof value === 'string' ? value : '';
  }

  /** Points the sidecar at a renamed note (MRSF §6.2: `document` follows a rename). */
  setDocumentPath(documentPath: string): void {
    this.doc.set('document', documentPath);
  }

  /**
   * Every comment Drey can show, in file order. A list item without an `id`
   * or a `text` is not shown but stays in the file; missing `author`,
   * `timestamp` or `resolved` read as empty / open.
   */
  comments(): readonly MrsfComment[] {
    this.cache ??= this.items().flatMap((item) => {
      const comment = readComment(item);
      return comment === null ? [] : [comment];
    });
    return this.cache;
  }

  /** One comment by id, or `undefined`. */
  find(id: string): MrsfComment | undefined {
    return this.comments().find((c) => c.id === id);
  }

  get isEmpty(): boolean {
    return this.items().length === 0;
  }

  /** Appends a comment; its fields are written in MRSF's order. An id already present throws. */
  add(comment: MrsfComment): void {
    if (this.find(comment.id) !== undefined) {
      throw new Error(`A comment with id "${comment.id}" exists already.`);
    }
    const node = this.doc.createNode(orderedFields(clampTexts(comment))) as YAMLMap;
    this.seq().add(node);
    this.cache = null;
    this.ops.push({ kind: 'add', comment });
  }

  /** Changes fields of one comment; `null` removes a field. Unknown ids throw. */
  update(id: string, patch: MrsfCommentPatch): void {
    const item = this.itemOf(id);
    this.ops.push(updateOp(this.find(id) ?? { id }, patch));
    for (const [key, value] of Object.entries(clampTexts(patch))) {
      if (value === null) {
        item.delete(key);
      } else if (value !== undefined) {
        // A list (x_drey_places) becomes a node here, or it would read back as nothing until the file is written.
        item.set(key, typeof value === 'object' ? this.doc.createNode(value) : value);
      }
    }
    this.cache = null;
  }

  /**
   * Deletes one comment the way MRSF §9.1 says: its direct replies are
   * promoted — they inherit its targeting fields when they carry none, and
   * reply to its parent (or become roots).
   */
  remove(id: string): void {
    const parent = this.find(id);
    if (parent === undefined) {
      throw new Error(`No comment with id "${id}".`);
    }
    for (const reply of this.comments().filter((c) => c.reply_to === id)) {
      const item = this.itemOf(reply.id);
      if (TARGETING.every((field) => reply[field] === undefined)) {
        for (const field of TARGETING) {
          if (parent[field] !== undefined) {
            item.set(field, parent[field]);
          }
        }
      }
      if (parent.reply_to === undefined) {
        item.delete('reply_to');
      } else {
        item.set('reply_to', parent.reply_to);
      }
    }
    const seq = this.seq();
    seq.items.splice(seq.items.indexOf(this.itemOf(id)), 1);
    this.cache = null;
    this.ops.push({ kind: 'remove', id, seen: readingOf(parent) });
  }

  /** Whether anything was changed since the last {@link takeOps}. */
  get changed(): boolean {
    return this.ops.length > 0;
  }

  /**
   * What was changed since the last call, as operations on single comments: whoever writes the file applies them to
   * it as it stands (`applySidecarOps`), never this whole text over somebody else's comments.
   */
  takeOps(): SidecarOp[] {
    const taken = this.ops;
    this.ops = [];
    return taken;
  }

  toString(): string {
    const text = this.doc.toString(STRINGIFY);
    return this.eol === '\n' ? text : text.replace(/\r?\n/g, this.eol);
  }

  private seq(): YAMLSeq {
    return this.doc.get('comments') as YAMLSeq;
  }

  private items(): YAMLMap[] {
    return this.seq().items.filter((item): item is YAMLMap => isMap(item));
  }

  private itemOf(id: string): YAMLMap {
    const item = this.items().find((candidate) => scalarString(candidate.get('id')) === id);
    if (item === undefined) {
      throw new Error(`No comment with id "${id}".`);
    }
    return item;
  }
}
