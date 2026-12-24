// i18n: catalog
/**
 * A note an opened step shows (req-417, ADR-0110): the
 * read-only Markdown editor in Source mode with its line gutter, inside a
 * card with the note's name and Copy in its head and its own scroll after
 * eight lines — so a note reads exactly as in its tab, same grammar and
 * colours. The editor exists only while the step is open: `mount` builds
 * it, `unmount` destroys it.
 */
import { createMarkdownView, type MarkdownViewHandle } from '@markdown-surface/create-view';
import type { TranscriptTool } from '../../../shared/plugin-api/renderer';
import { el, type TranscriptDeps } from './transcript-dom';

export interface NoteCard {
  readonly node: HTMLElement;
  mount(): void;
  unmount(): void;
}

/** A copy button: an icon with the label as tooltip, "Copied" for a moment after a click. */
export function copyButton(deps: Pick<TranscriptDeps, 't' | 'icon'>, text: () => string, label: string): HTMLButtonElement {
  const button = el('button', 'tx-copy');
  button.type = 'button';
  button.title = label;
  button.setAttribute('aria-label', label);
  button.append(deps.icon('copy', 14));
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    void navigator.clipboard.writeText(text()).then(
      () => {
        button.title = deps.t('transcript.copied');
        setTimeout(() => (button.title = label), 1_200);
      },
      () => undefined,
    );
  });
  return button;
}

export function noteCard(deps: TranscriptDeps, note: NonNullable<TranscriptTool['note']>): NoteCard {
  const node = el('div', 'tx-note');
  const head = el('div', 'tx-note-head');
  head.append(el('span', 'tx-note-name', note.name), copyButton(deps, () => note.text, deps.t('transcript.copy_note')));
  const body = el('div', 'tx-note-body');
  node.append(head, body);
  let view: MarkdownViewHandle | null = null;
  return {
    node,
    mount: (): void => {
      if (view === null) {
        view = createMarkdownView({
          parent: body,
          doc: note.text,
          mode: 'source',
          editable: false,
          ...(note.firstLine !== undefined ? { firstLine: note.firstLine } : {}),
        });
      }
    },
    unmount: (): void => {
      view?.destroy();
      view = null;
      body.replaceChildren();
    },
  };
}
