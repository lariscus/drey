/**
 * A diagram changed live by Pia (req-654, ADR-0124): a diagram cannot carry
 * inline marks, so her write lands in the file and a **change record** in the
 * diagram's own MRSF sidecar keeps the version before it. The owner keeps
 * the change (accept) or restores the previous version (reject) — the latter
 * only while the file is unchanged since her write, so a later edit of his
 * is never thrown away. Pure.
 */
import { sameAuthor } from './companion-author';
import type { MrsfComment } from './mrsf-types';
// A type only: the renderer imports this file without the YAML model, which loads lazily.
import type { MrsfSidecar } from './mrsf-sidecar';
import { mrsfTimestamp, newCommentId } from './sidecar-path';

/** The MRSF `type` of a change record. */
export const DIAGRAM_CHANGE_TYPE = 'change';

/** The diagram files Pia writes live with a change record: draw.io drawings (a PNG as a `data:` address), PlantUML source. */
export function canRecordChange(path: string): boolean {
  return /\.(drawio|drawio\.svg|drawio\.png|puml|plantuml)$/i.test(path);
}

/** Whether a comment is a diagram change record. */
export function isDiagramChange(comment: MrsfComment): boolean {
  return comment.type === DIAGRAM_CHANGE_TYPE && comment.x_drey_previous !== undefined;
}

/** A short content hash (FNV-1a, 32 bit) of the text with LF line ends — enough to tell "unchanged since". */
export function contentHash(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** One write to a diagram, as its record keeps it. */
export interface DiagramWrite {
  readonly author: string;
  readonly previous: string;
  readonly after: string;
  /** How many parts of a drawing it changes, where that was counted. */
  readonly changes?: number;
}

/** The record of a write, and how the record is as it was before when the write did not happen. */
export interface RecordedWrite {
  readonly id: string;
  takeBack(sidecar: MrsfSidecar): void;
}

/**
 * Records a write of a diagram. While the file still holds what the open record of the same author wrote last, that
 * record goes on: it keeps the version before its first write and takes the new hash, one card per diagram. Once
 * somebody else changed the file, that record ends and a new one keeps what he made of it.
 */
export function recordDiagramChange(sidecar: MrsfSidecar, { author, previous, after, changes }: DiagramWrite): RecordedWrite {
  const standing = sidecar.comments().find((c) => isDiagramChange(c) && !c.resolved && sameAuthor(c.author, author));
  const fields = { timestamp: mrsfTimestamp(), x_drey_written: contentHash(after) };
  if (standing !== undefined && canRestore(standing, previous)) {
    const { id, timestamp, x_drey_written, x_drey_changes } = standing;
    const all = changes === undefined || x_drey_changes === undefined ? null : x_drey_changes + changes;
    sidecar.update(id, { ...fields, x_drey_changes: all });
    return { id, takeBack: (now) => now.update(id, { timestamp, x_drey_written: x_drey_written ?? null, x_drey_changes: x_drey_changes ?? null }) };
  }
  if (standing !== undefined) {
    sidecar.update(standing.id, { resolved: true, x_drey_outcome: 'superseded' });
  }
  const id = newCommentId();
  sidecar.add({
    id,
    author,
    text: '',
    resolved: false,
    type: DIAGRAM_CHANGE_TYPE,
    x_drey_previous: previous.replace(/\r\n/g, '\n'),
    ...(changes === undefined ? {} : { x_drey_changes: changes }),
    ...fields,
  });
  const takeBack = (now: MrsfSidecar): void => {
    now.remove(id);
    if (standing !== undefined) {
      now.update(standing.id, { resolved: false, x_drey_outcome: null });
    }
  };
  return { id, takeBack };
}

/** Whether reject may restore the previous version: the file still holds exactly what Pia wrote. */
export function canRestore(record: MrsfComment, current: string): boolean {
  return record.x_drey_written !== undefined && contentHash(current) === record.x_drey_written;
}
