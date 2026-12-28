import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import type { MessageParts } from './message-parts.js';
import type { ThingMarks } from './thing-marks.js';
import { isAbsoluteNotePath } from '../../../shared/conversation';
import { drawingFormat } from '../../../shared/drawing/drawing-file';

type ShownFile = NonNullable<OpenDocumentInfo['file']>;

/** The draw.io drawing a tab of its editor shows. Not one in a PNG: main admits no picture as the document of a message. */
export function drawingShown(doc: Pick<OpenDocumentInfo, 'file'>): ShownFile | null {
  const format = doc.file === undefined ? null : drawingFormat(doc.file.path);
  return doc.file === undefined || format === null || format === 'png' ? null : doc.file;
}

/** The note chip and the selection chip follow the focus document, the middle one of the band (req-763): the only thing a tab changes in the chat. */
export function followFocus(api: DreyPluginApi, parts: MessageParts, things: Pick<ThingMarks, 'follow'>): void {
  const syncNote = (): void => {
    const focus = api.documents.focus();
    // SDK 1.179: a read-only claimed file (a worker's, untrusted) is not followed; the chip stays empty.
    things.follow(focus?.path ?? null, focus?.kind === 'text' ? (focus.vaultId ?? undefined) : undefined);
    const drawing = focus === null ? null : drawingShown(focus);
    if (drawing !== null) {
      parts.openNote(drawing.path);
    } else if (focus !== null && focus.kind === 'text' && focus.readOnly !== true) {
      parts.openNote(focus.path);
    } else {
      parts.closeNote();
    }
  };
  // req-490: the open note's selection, followed for the composer's chip (nothing rides unseen).
  const followSelection = (): void => {
    const focus = api.documents.focus();
    const text = focus === null || focus.kind !== 'text' || focus.readOnly === true ? null : (focus.selection?.text ?? null);
    // 858's third later change: the tab it was made in rides with it, whatever the note chip says.
    // M3 (review round 4): a tab of no vault whose name is no path on disk was never saved, and says so.
    parts.followSelection(text, focus === null ? null : { path: focus.path, ...(focus.vaultId !== null ? { vaultId: focus.vaultId } : isAbsoluteNotePath(focus.path) ? {} : { unsaved: true as const }) });
  };
  syncNote();
  followSelection();
  api.documents.onChange((event) => {
    if (event.type === 'active-changed' || event.type === 'docs-changed' || event.type === 'focus-changed') {
      syncNote();
      followSelection();
    } else if (event.type === 'selection-changed') {
      followSelection();
    }
  });
}
