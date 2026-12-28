/**
 * The chat note's frontmatter, written (ADR-0048): the fence of a new note, and a targeted change of the few chat
 * fields on an existing one — every other key (and its style and comments) survives, the approach of
 * `shared/frontmatter.ts`. Uses `yaml`, so it stays out of `chat-note/`, which a plugin renderer bundles.
 */
import { Document, Scalar, isScalar, parseDocument, type YAMLSeq } from 'yaml';
import { lineEndingOf, toLf, withLineEnding } from '../../line-endings';
import type { ChosenModel } from '../../plugin-api';
import { CHAT_KIND } from '../chat-note';
import { frontmatterBlock } from '../../frontmatter-end';

/** The fields a write may change; `title` is quoted like at creation. */
export interface ChatFrontmatterPatch {
  readonly updated?: string;
  readonly model?: string;
  readonly provider?: string;
  readonly session?: string | null;
  readonly effort?: string | null;
  readonly profile?: string;
  readonly pickedModel?: ChosenModel | null;
  readonly title?: string;
  /** D-293: a turn read a *Private* folder; never taken back. */
  readonly readPrivate?: true;
  /** ADR-0152: every source of text from others the chat read so far; never taken back. */
  readonly readForeign?: readonly string[];
}

/** The first fence of a new chat note, no turns yet. */
export interface NewChatFrontmatter {
  readonly provider: string;
  readonly model: string | null;
  readonly title: string;
  readonly note: string | null;
  readonly about: string | null;
  readonly stamp: string;
}

export function newChatNoteText(init: NewChatFrontmatter): string {
  const doc = new Document();
  doc.set('kind', plainScalar(CHAT_KIND));
  if (init.model !== null) {
    doc.set('model', plainScalar(init.model));
  }
  doc.set('provider', plainScalar(init.provider));
  doc.set('title', quotedScalar(init.title));
  if (init.note !== null) {
    // Quoted: the `::` separator must not parse as a YAML mapping.
    doc.set('note', quotedScalar(init.note));
  }
  if (init.about !== null) {
    doc.set('about', quotedScalar(init.about));
  }
  doc.set('created', quotedScalar(init.stamp));
  doc.set('updated', quotedScalar(init.stamp));
  return `---\n${yamlText(doc)}---\n`;
}

/**
 * `next` is the edited text of `raw` (the file as read); it is patched on its LF view and written with `raw`'s
 * ending, so a CRLF note stays CRLF (req-50).
 */
export function patchChatFrontmatter(raw: string, next: string, patch: ChatFrontmatterPatch): string {
  return withLineEnding(patchLf(toLf(next), patch), lineEndingOf(raw));
}

function patchLf(noteText: string, patch: ChatFrontmatterPatch): string {
  const block = frontmatterBlock(noteText);
  if (block === null) {
    return noteText; // never add a header that wasn't there
  }
  const doc = parseDocument(block.yaml);
  if (doc.errors.length > 0) {
    return noteText;
  }
  if (patch.updated !== undefined) {
    setScalar(doc, 'updated', patch.updated, true);
  }
  if (patch.title !== undefined) {
    // Quoted like at creation — titles carry spaces, colons, quotes.
    setScalar(doc, 'title', patch.title, true);
  }
  if (patch.model !== undefined) {
    setScalar(doc, 'model', patch.model, false);
  }
  if (patch.provider !== undefined) {
    setScalar(doc, 'provider', patch.provider, false);
  }
  if (patch.readPrivate === true) {
    doc.set('readPrivate', true);
  }
  if (patch.readForeign !== undefined) {
    doc.set('readForeign', oneLine(doc, patch.readForeign));
  }
  setOrDrop(doc, 'session', patch.session);
  setOrDrop(doc, 'effort', patch.effort);
  setOrDrop(doc, 'profile', patch.profile);
  if (patch.pickedModel !== undefined) {
    setOrDrop(doc, 'pickedModel', patch.pickedModel?.id ?? null);
    setOrDrop(doc, 'pickedProvider', patch.pickedModel?.provider ?? null);
    setOrDrop(doc, 'pickedAddress', patch.pickedModel?.baseUrl || null);
  }
  // Nothing went into an empty block: the YAML would be written as `null`.
  return doc.contents === null ? noteText : `---\n${yamlText(doc)}---\n${noteText.slice(block.end)}`;
}

function yamlText(doc: Document): string {
  const yaml = doc.toString({ flowCollectionPadding: false, lineWidth: 0 });
  return yaml.endsWith('\n') ? yaml : `${yaml}\n`;
}

/** The names on one line, each quoted: the chat note's reader takes no YAML. */
function oneLine(doc: Document, names: readonly string[]): YAMLSeq {
  const list = doc.createNode([]) as YAMLSeq;
  list.flow = true;
  list.items = names.map(quotedScalar);
  return list;
}

function plainScalar(value: string): Scalar {
  const node = new Scalar(value);
  node.type = Scalar.PLAIN;
  return node;
}

function quotedScalar(value: string): Scalar {
  const node = new Scalar(value);
  node.type = Scalar.QUOTE_DOUBLE;
  return node;
}

/** Undefined leaves the key; null removes it rather than writing `key: null`. */
function setOrDrop(doc: Document, key: string, value: string | null | undefined): void {
  if (value === null) {
    if (doc.has(key)) {
      doc.delete(key);
    }
  } else if (value !== undefined) {
    setScalar(doc, key, value, false);
  }
}

function setScalar(doc: Document, key: string, value: string, quoted: boolean): void {
  const node = doc.get(key, true);
  if (isScalar(node)) {
    node.value = value;
    node.type = quoted ? Scalar.QUOTE_DOUBLE : Scalar.PLAIN;
    return;
  }
  doc.set(key, quoted ? quotedScalar(value) : plainScalar(value));
}
