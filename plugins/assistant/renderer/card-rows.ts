/**
 * The Assistant's own rows inside a conversation (req-390; since req-943 drawn only through the card renderers of
 * `card-renderers.ts`, req-942): the vault-context chip and the row about a written
 * section. Until req-943 this was `thread-rows.ts` and also drew the build line, the comments-left rows and the task
 * block — the build line is now a `handOver` message, the comments-left rows `line` cards, and the task block is read
 * by `turn-cards.ts` and drawn by `task-block.ts`.
 */
// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { ChatNoteTurn } from '../shared/chat-note.js';
import { baseName, el } from './dom.js';
import { firstLine } from '../../../shared/conversation';

/** The open/closed state of the chips this plugin draws (session state). */
export interface ChipFolds {
  isOpen(key: string): boolean;
  toggle(key: string): void;
}

export interface CardRows {
  /** `key` (req-942): the fold's own key, for a card renderer's chip; absent, the turn's index names it. */
  contextChip(turn: ChatNoteTurn, index: number, key?: string): HTMLElement;
  written(section: string, phase: 'running' | 'done'): HTMLElement;
}

export function createCardRows(api: DreyPluginApi, chips: ChipFolds): CardRows {
  const contextSummary = (turn: ChatNoteTurn): string => {
    const status = turn.contextStatus;
    if (status === null) {
      return api.i18n.t('assistant.context_chip.sections', { count: turn.context.length });
    }
    if (status.kind === 'empty') {
      return api.i18n.t('assistant.context_chip.none');
    }
    if (status.kind === 'unavailable' || status.kind === 'disabled') {
      return api.i18n.t('assistant.context_chip.unavailable');
    }
    if (status.kind === 'unregistered') {
      return api.i18n.t('assistant.context_chip.unregistered');
    }
    return api.i18n.t('assistant.context_chip.failed', { message: firstLine(status.message) });
  };

  const contextHint = (status: NonNullable<ChatNoteTurn['contextStatus']>): string => {
    if (status.kind === 'empty') {
      return api.i18n.t('assistant.context_chip.hint_empty');
    }
    if (status.kind === 'unavailable') {
      return api.i18n.t('assistant.context_chip.hint_unavailable');
    }
    if (status.kind === 'disabled') {
      return api.i18n.t('assistant.context_chip.hint_disabled');
    }
    if (status.kind === 'unregistered') {
      return api.i18n.t('assistant.context_chip.hint_unregistered');
    }
    return status.message;
  };

  /**
   * Vault-context citations (ADR-0072): one collapsible chip listing
   * what this turn was given; a click opens the source file. A chip-on
   * turn with NO hits still gets a chip — the persisted contextStatus
   * says why (nothing found / not available / failed) instead of silent
   * nothing.
   */
  const contextChip = (turn: ChatNoteTurn, index: number, own?: string): HTMLElement => {
    const key = own ?? `${index}:ctx`;
    const expanded = chips.isOpen(key);
    const chip = el('div', 'tool-chip context-chip' + (expanded ? ' open' : '') + (turn.contextStatus !== null ? ' muted' : ''));
    const summary = el('button', 'tool-chip-summary');
    summary.type = 'button';
    summary.appendChild(el('span', undefined, contextSummary(turn)));
    summary.addEventListener('click', () => chips.toggle(key));
    chip.appendChild(summary);
    if (expanded) {
      const list = el('div', 'tool-chip-body context-list');
      const status = turn.contextStatus;
      if (status === null) {
        for (const cite of turn.context) {
          const row = el('button', 'context-cite');
          row.type = 'button';
          const where = cite.vault !== undefined ? `${cite.vault} · ${baseName(cite.path)}` : baseName(cite.path);
          row.textContent = `${where} — ${cite.heading}`;
          const place = cite.vault !== undefined ? `${cite.vault} · ${cite.path}` : cite.path;
          row.title = api.i18n.t('assistant.context_chip.cite', { place, line: cite.line });
          row.addEventListener('click', () => {
            void api.documents.open(cite.path, cite.line > 0 ? cite.line : undefined);
          });
          list.appendChild(row);
        }
      } else {
        list.appendChild(el('div', 'context-hint', contextHint(status)));
      }
      chip.appendChild(list);
    }
    return chip;
  };

  /** One row of the thread about the note: `✓ Section · written`, `● Writing · Section` (boards 7ao, 7aj). */
  const written = (section: string, phase: 'running' | 'done'): HTMLElement => {
    const row = el('div', phase === 'running' ? 'note-row running' : 'note-row');
    row.appendChild(el('span', 'note-row-mark', phase === 'running' ? '●' : '✓'));
    row.appendChild(el('span', 'note-row-text', api.i18n.t(phase === 'running' ? 'assistant.thread.writing' : 'assistant.thread.written', { section })));
    return row;
  };


  return { contextChip, written };
}
