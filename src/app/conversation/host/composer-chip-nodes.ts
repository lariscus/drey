/**
 * The chips above a composer's input (SDK 1.169, req-944): each one a quiet pill with its name and, where the owner
 * may leave it out, a ×. Moved from the Assistant's composer (its `chipNode`, `queuedChip`, `referenceChip` and
 * `selection-chip.ts`), drawn the same; the words come from the base's catalog.
 */
import type { ComposerLeadChip } from '../panel-api';
import type { DreyPluginApi, TurnAttachment } from '../../../../shared/plugin-api/renderer';
import { baseName, el, icon } from './dom';
import { attachHoverCard, type Box } from './hover-card';

type ChipApi = Pick<DreyPluginApi, 'i18n' | 'documents'>;

/** How many lines of the selection the hover card shows. */
export const SELECTION_PEEK_LINES = 6;

/** The lines the chip counts: a trailing line break (a whole line selected) opens no extra line. */
export function selectionLines(text: string): number {
  const body = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  return body === '' ? 1 : body.split('\n').length;
}

/** The start the hover card shows: the first lines, an ellipsis line when more follow. */
export function selectionPeek(text: string, max = SELECTION_PEEK_LINES): readonly string[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
  return lines.length > max ? [...lines.slice(0, max), '…'] : lines;
}

/** The × of a chip: `title` is its words (title and accessible name). */
function dropButton(title: string, run: () => void): HTMLButtonElement {
  const remove = el('button', 'chip-x') as HTMLButtonElement;
  remove.type = 'button';
  remove.appendChild(icon('x', 16));
  remove.title = title;
  remove.setAttribute('aria-label', title);
  remove.addEventListener('click', run);
  return remove;
}

/** A chip the composer leads with (a target's loaded item, a *Revise* reference). */
export function leadChipNode(lead: ComposerLeadChip): HTMLElement {
  const chip = el('span', `chip ${lead.look}`);
  if (lead.drop === undefined) {
    chip.textContent = lead.label;
    return chip;
  }
  chip.appendChild(el('span', 'chip-name', lead.label));
  chip.appendChild(dropButton(lead.drop.title, () => lead.drop?.run()));
  return chip;
}

/** The message waiting for the running turn (req-464): its first words, the whole on hover; × drops it. */
export function queuedChipNode(api: ChipApi, text: string, onDrop: () => void): HTMLElement {
  const chip = el('span', 'chip queued'); // i18n-ignore: class names
  chip.title = api.i18n.t('conversation.composer.queued', { text });
  chip.appendChild(icon('history'));
  const flat = text.replace(/\s+/g, ' ').trim();
  chip.appendChild(el('span', 'chip-name', flat.length > 48 ? `${flat.slice(0, 47)}…` : flat));
  chip.appendChild(dropButton(api.i18n.t('conversation.composer.queued_remove'), onDrop));
  return chip;
}

/** req-490: *Selection · N lines*, its start on hover (inside `areaOf`); × leaves it out of this message only. */
export function selectionChipNode(api: ChipApi, text: string, onDrop: () => void, areaOf: () => Box): HTMLElement {
  const chip = el('span', 'chip selection'); // i18n-ignore: class names
  chip.tabIndex = 0;
  chip.appendChild(icon('text-select'));
  chip.appendChild(el('span', 'chip-name', api.i18n.t('conversation.composer.selection', { count: selectionLines(text) })));
  chip.appendChild(dropButton(api.i18n.t('conversation.composer.selection_remove'), onDrop));
  const card = el('div', 'selection-peek');
  for (const line of selectionPeek(text)) {
    card.appendChild(el('div', 'selection-peek-line', line === '' ? ' ' : line));
  }
  attachHoverCard(chip, card, areaOf);
  return chip;
}

/** The note chip: the document the message is about; × leaves it out. */
export function noteChipNode(api: ChipApi, path: string, onDrop: () => void, refused: string | null = null): HTMLElement {
  // Review of 95f3e3f18: a note main left out of the last turn says why, in its title.
  const chip = el('span', refused === null ? 'chip note' : 'chip note refused'); // i18n-ignore: class names
  chip.title = refused ?? path;
  // What the tab calls it: every ticket document's file is `ticket.md` (D-15).
  chip.appendChild(el('span', 'chip-name', api.documents.get(path)?.name ?? baseName(path)));
  chip.appendChild(dropButton(api.i18n.t('conversation.composer.note_remove'), onDrop));
  return chip;
}

/** An attachment's chip: a file, an unsaved tab's snapshot or an image; × takes it off the message. */
export function attachmentChipNode(api: ChipApi, attachment: TurnAttachment, onDrop: () => void): HTMLElement {
  const look = attachment.kind === 'file' ? 'chip' : attachment.kind === 'scratch' ? 'chip scratch' : 'chip image'; // i18n-ignore: class names
  const chip = el('span', look);
  const path = attachment.kind === 'image-data' ? null : attachment.path;
  chip.title = attachment.kind === 'scratch' ? api.i18n.t('conversation.composer.scratch_title', { path: attachment.path }) : (path ?? api.i18n.t('conversation.composer.image_pasted'));
  const name = path === null ? api.i18n.t('conversation.composer.image_pasted') : (api.documents.get(path)?.name ?? baseName(path));
  chip.appendChild(el('span', 'chip-name', name));
  chip.appendChild(dropButton(api.i18n.t('conversation.composer.attachment_remove'), onDrop));
  return chip;
}
