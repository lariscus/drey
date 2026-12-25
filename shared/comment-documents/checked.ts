/** The forms a plugin's answers must have (ADR-0163): each is copied field by field, so nothing else gets through. */
import type { CommentDocument, CommentDocumentInfo, CommentKept, CommentWriter, DocumentMessage, DocumentText, DocumentThread } from './types';

type Fields = Readonly<Record<string, unknown>>;

function wrong(field: string): never {
  throw new TypeError(`the answer has no valid "${field}"`);
}

const fieldsOf = (value: unknown, field: string): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : wrong(field));

const textOf = (value: unknown, field: string): string => (typeof value === 'string' ? value : wrong(field));

/** A name something is found by again: not empty, one line. */
const keyOf = (value: unknown, field: string): string => (typeof value === 'string' && /^\S(?:.*\S)?$/u.test(value) ? value : wrong(field));

function listOf<T>(value: unknown, field: string, one: (entry: unknown) => T): readonly T[] {
  return Array.isArray(value) ? value.map(one) : wrong(field);
}

export function checkedInfo(value: unknown): CommentDocumentInfo {
  const { id, title, folder } = fieldsOf(value, 'document');
  return { id: keyOf(id, 'id'), title: textOf(title, 'title'), folder: folder === null ? null : textOf(folder, 'folder') };
}

/** The documents a plugin lists; one of another form is left out and named to `leftOut`. */
export function checkedInfos(value: unknown, leftOut: (error: unknown) => void): readonly CommentDocumentInfo[] {
  return listOf(value, 'list', (entry) => {
    try {
      return [checkedInfo(entry)];
    } catch (error) {
      leftOut(error);
      return [];
    }
  }).flat();
}

const checkedText = (value: unknown): DocumentText => {
  const { part, heading, text } = fieldsOf(value, 'texts');
  return { part: textOf(part, 'texts.part'), heading: textOf(heading, 'texts.heading'), text: textOf(text, 'texts.text') };
};

const checkedMessage = (value: unknown): DocumentMessage => {
  const { id, author, at, text, by, sent } = fieldsOf(value, 'messages');
  return {
    id: keyOf(id, 'messages.id'),
    author: textOf(author, 'messages.author'),
    at: textOf(at, 'messages.at'),
    text: textOf(text, 'messages.text'),
    // A writer Drey does not know counts as unsent (`isVisible`).
    by: textOf(by, 'messages.by') as CommentWriter,
    sent: sent === true,
  };
};

const checkedThread = (value: unknown): DocumentThread => {
  const { id, part, heading, quote, occurrence, resolved, messages } = fieldsOf(value, 'threads');
  return {
    id: keyOf(id, 'threads.id'),
    part: textOf(part, 'threads.part'),
    heading: textOf(heading, 'threads.heading'),
    quote: textOf(quote, 'threads.quote'),
    ...(occurrence === undefined ? {} : { occurrence: countOf(occurrence) }),
    resolved: resolved === true,
    messages: listOf(messages, 'messages', checkedMessage),
  };
};

const countOf = (value: unknown): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : wrong('threads.occurrence'));

/** The document of one read; `null`: the plugin has none of this name. A wrong part closes the whole: half of it would look like all. */
export function checkedDocument(value: unknown): CommentDocument | null {
  if (value === null) {
    return null;
  }
  const { texts, threads } = fieldsOf(value, 'document');
  return { ...checkedInfo(value), texts: listOf(texts, 'texts', checkedText), threads: listOf(threads, 'threads', checkedThread) };
}

export function checkedKept(value: unknown): CommentKept {
  const { kept, thread, reason } = fieldsOf(value, 'kept');
  if (kept === true) {
    return { kept, thread: keyOf(thread, 'thread') };
  }
  return kept === false ? { kept, reason: textOf(reason, 'reason') } : wrong('kept');
}
