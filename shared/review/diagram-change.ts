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

/** Before the id of a change record where a turn names the step it kept (`ChatToolEntry.step`): the version before lies in the drawing's own record. */
export const DRAWING_STEP = 'drawing:';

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

/**
 * Records the assistant's live write of a diagram. An open record of its own already
 * standing keeps its previous version (the one before its first unsettled
 * write) and takes the new hash — one card per diagram, not one per write.
 * Returns the record's id.
 */
export function recordDiagramChange(sidecar: MrsfSidecar, change: { readonly author: string; readonly previous: string; readonly after: string }): string {
  const standing = sidecar.comments().find((c) => isDiagramChange(c) && !c.resolved && sameAuthor(c.author, change.author));
  const fields = { timestamp: mrsfTimestamp(), x_drey_written: contentHash(change.after) };
  if (standing !== undefined) {
    sidecar.update(standing.id, fields);
    return standing.id;
  }
  const id = newCommentId();
  sidecar.add({
    id,
    author: change.author,
    text: '',
    resolved: false,
    type: DIAGRAM_CHANGE_TYPE,
    x_drey_previous: change.previous.replace(/\r\n/g, '\n'),
    ...fields,
  });
  return id;
}

/** Whether reject may restore the previous version: the file still holds exactly what Pia wrote. */
export function canRestore(record: MrsfComment, current: string): boolean {
  return record.x_drey_written !== undefined && contentHash(current) === record.x_drey_written;
}
