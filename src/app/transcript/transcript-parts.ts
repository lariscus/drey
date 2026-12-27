// i18n: catalog
/**
 * The pieces of the transcript's entries that need no transcript state
 * (req-390, ADR-0110): a tool call's row (time · icon · verb · target ·
 * meta · chevron — req-417's quiet 26 px row) and a message's images and file chips. Clicks look the entry
 * up again through `current`, so a kept node calls the newest callback.
 */
import type { TranscriptEntry, TranscriptTool } from '../../../shared/plugin-api/renderer';
import { resolveVaultImageUrl } from '@markdown-surface/vault-image';
import { changesLabel, el, type TranscriptDeps } from './transcript-dom';

type Of<K extends TranscriptEntry['kind']> = Extract<TranscriptEntry, { kind: K }>;

/** The icon a row draws when the entry names none. */
function iconOf(tool: TranscriptTool): string {
  if (tool.state === 'locked') {
    return 'lock';
  }
  return tool.icon ?? (tool.glyph === 'edit' ? 'pencil' : tool.glyph === 'run' ? 'play' : 'circle-check');
}

/** The row's dot; a locked call's is the lock, named for a reader (req-819). */
function dotOf(tool: TranscriptTool, deps: Pick<TranscriptDeps, 't' | 'icon'>): HTMLElement {
  if (tool.state !== 'locked') {
    return el('span', 'tx-dot');
  }
  const lock = el('span', 'tx-dot tx-lock');
  lock.append(deps.icon('lock', 12));
  lock.title = deps.t('transcript.locked');
  lock.setAttribute('aria-label', deps.t('transcript.locked'));
  return lock;
}

/** The chevron at the end of a row or summary that opens; CSS turns it down while open. */
export function chevron(deps: Pick<TranscriptDeps, 'icon'>): HTMLElement {
  const span = el('span', 'tx-chev');
  span.append(deps.icon('chevron-right', 12));
  return span;
}

/** One tool call as a quiet row; `tag` is `summary` when the row heads a fold. */
export function toolRow(
  tool: TranscriptTool,
  tag: 'div' | 'summary',
  deps: Pick<TranscriptDeps, 't' | 'icon'>,
  runningLabel: (since: number) => string,
): HTMLElement {
  const { t } = deps;
  const row = el(tag, 'tx-step');
  row.dataset['state'] = tool.state;
  if (tool.time !== undefined && tool.time !== '') {
    row.append(el('span', 'tx-time', tool.time));
  }
  const icon = el('span', 'tx-step-icon');
  icon.append(deps.icon(iconOf(tool), 14));
  if (tool.state === 'locked') {
    // req-848: the chat look shows the lock once, as the row's icon; it carries the name the dot carries in the run view.
    icon.title = t('transcript.locked');
    icon.setAttribute('aria-label', t('transcript.locked'));
  }
  const name = el('span', 'tx-tool');
  const glyph = tool.glyph === 'run' ? '▶ ' : tool.glyph === 'edit' ? '✎ ' : '';
  if (glyph !== '') {
    // The run view's lead glyph; the chat look shows the icon instead (req-417).
    name.append(el('span', 'tx-glyph', glyph));
  }
  name.append(tool.name);
  if (tool.target === undefined || tool.target === '') {
    // D-153: a row without a target is a sentence, which the chat look may cut — its words stay readable on hover.
    name.title = tool.name;
  }
  // The name and its target are one run of words, so that a line breaks between two of them.
  const said = el('span', 'tx-said');
  said.append(name);
  row.append(dotOf(tool, deps), icon, said);
  if (tool.glyph === 'edit') {
    row.classList.add('tx-step-edit');
  }
  if (tool.target !== undefined && tool.target !== '') {
    const target = el('span', 'tx-target', tool.target);
    target.title = tool.targetTitle ?? tool.target;
    said.append(' ', target);
  }
  if (tool.changes !== undefined && (tool.changes.added > 0 || tool.changes.removed > 0)) {
    row.append(el('span', 'tx-changes', changesLabel(tool.changes)));
  }
  if (tool.result !== undefined && tool.result !== '') {
    const said = tool.state === 'failed' ? t('transcript.failed', { result: tool.result }) : tool.result;
    const outcome = el('span', 'tx-outcome', said);
    outcome.title = tool.state === 'failed' ? t('transcript.failed', { result: tool.resultTitle ?? tool.result }) : (tool.resultTitle ?? said);
    row.append(outcome);
  } else if (tool.state === 'running') {
    const pill = el('span', 'tx-outcome tx-running', t('transcript.running_plain'));
    if (tool.startedAt !== undefined) {
      pill.dataset['since'] = String(tool.startedAt);
      pill.textContent = runningLabel(tool.startedAt);
    }
    row.append(pill);
  }
  if (tag === 'summary') {
    row.append(chevron(deps));
  }
  return row;
}

/** The row of a call with the pictures it showed the model under it. */
export function shownNode(row: HTMLElement, pictures: TranscriptTool['pictures']): HTMLElement {
  if (pictures === undefined || pictures.length === 0) {
    return row;
  }
  const shown = el('div', 'tx-shown');
  for (const { src, alt } of pictures) {
    const img = el('img', 'tx-shown-picture');
    img.src = src;
    img.alt = alt;
    img.title = alt;
    img.loading = 'lazy';
    // The file is gone or another one now: what went out can no longer be shown.
    img.addEventListener('error', () => img.remove());
    shown.append(img);
  }
  const node = el('div', 'tx-shown-step');
  node.append(row, shown);
  return node;
}

/**
 * The images a message carries; a path that escapes the vault is not drawn,
 * and one that does not load becomes a file chip with its name.
 */
export function imagesNode(
  entry: Of<'user'>,
  current: (key: string) => TranscriptEntry | undefined,
  activeVaultId: () => string | null,
): HTMLElement | null {
  const images = entry.images ?? [];
  if (images.length === 0) {
    return null;
  }
  const row = el('div', 'tx-images');
  images.forEach((image, index) => {
    const src = image.src ?? (image.path !== undefined ? resolveVaultImageUrl(null, image.path, image.vaultId ?? activeVaultId()) : null);
    if (src === null) {
      return; // a path that escapes the vault is not drawn
    }
    const img = el('img', 'tx-image');
    img.src = src;
    img.alt = image.alt;
    img.title = image.title ?? image.alt;
    img.loading = 'lazy';
    const open = (): void => {
      const now = current(entry.key);
      (now?.kind === 'user' ? now.images?.[index] : undefined)?.open?.();
    };
    if (image.open !== undefined) {
      img.classList.add('tx-openable');
      img.addEventListener('click', open);
    }
    img.addEventListener('error', () => {
      const chip = el('button', 'tx-attachment', image.alt);
      chip.type = 'button';
      chip.title = image.title ?? image.alt;
      chip.addEventListener('click', open);
      img.replaceWith(chip);
    });
    row.append(img);
  });
  return row;
}

/** The files a message links to, as small chips. */
export function attachmentsNode(entry: Of<'user'>, current: (key: string) => TranscriptEntry | undefined): HTMLElement | null {
  const attachments = entry.attachments ?? [];
  if (attachments.length === 0) {
    return null;
  }
  const row = el('div', 'tx-attachments');
  attachments.forEach((attachment, index) => {
    const chip = el('button', 'tx-attachment', attachment.label);
    chip.type = 'button';
    chip.title = attachment.title ?? attachment.label;
    chip.addEventListener('click', () => {
      const now = current(entry.key);
      (now?.kind === 'user' ? now.attachments?.[index] : undefined)?.open?.();
    });
    row.append(chip);
  });
  return row;
}
