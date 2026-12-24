/**
 * The base's chip row of a composer (req-944, ADR-0133): above the
 * input the composer's lead chips, the queued message, the selection, the note and the attachments; in the tool row
 * the plugins' chips (`registerComposerChip`);
 * and the `@` completion over the mention sources. The composer keeps what the chips stand for (`host`) — every ×
 * and every pick calls back there. With the Assistant on it draws the Assistant's composer's chips; with it off, the
 * base composer's.
 */
import type { ContextChipId } from '../../../../shared/plugin-api/renderer';
import { contextChipId, NOTE_CHIP, SELECTION_CHIP, attachmentKey } from '../../../../shared/conversation';
import type { ComposerChipsHandle, ComposerChipsHost, ConversationPanelApi } from '../panel-api';
import { attachmentChipNode, leadChipNode, noteChipNode, queuedChipNode, selectionChipNode } from './composer-chip-nodes';
import { el, icon, isIconName } from './dom';
import type { Box } from './hover-card';
import { mentionCompletion } from './mention-completion';

type ChipsApi = Pick<ConversationPanelApi, 'conversations' | 'vault' | 'i18n' | 'documents'>;

const WINDOW_AREA = (): Box => ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight });

export function createComposerChips(api: ChipsApi, host: ComposerChipsHost): ComposerChipsHandle {
  const row = el('div', 'composer-chips');
  const tools = el('span', 'composer-tools');
  const pluginTools = el('span', 'composer-plugin-chips');
  tools.append(pluginTools);

  /** The plugins' chips that stand here, as buttons; read once per render, never per keystroke. */
  const renderPluginChips = (): void => {
    pluginTools.textContent = '';
    const context = host.context();
    for (const { chip, state } of api.conversations.composerChips(context)) {
      const button = el('button', `icon-btn plugin-chip${state.on ? ' on' : ''}`) as HTMLButtonElement;
      button.type = 'button';
      button.dataset['chip'] = chip.id;
      button.appendChild(icon(isIconName(chip.icon) ? chip.icon : 'wrench'));
      button.title = state.title;
      button.setAttribute('aria-label', state.title);
      button.setAttribute('aria-pressed', String(state.on));
      button.addEventListener('click', () => chip.toggle(host.context()));
      pluginTools.appendChild(button);
    }
  };

  const renderRow = (): void => {
    row.textContent = '';
    for (const lead of host.lead?.() ?? []) {
      row.appendChild(leadChipNode(lead));
    }
    const queued = host.queued();
    if (queued !== null) {
      row.appendChild(queuedChipNode(api, queued, () => host.dropQueued()));
    }
    const selection = host.selection();
    if (selection !== null) {
      row.appendChild(selectionChipNode(api, selection.text, () => host.dropSelection(), host.area ?? WINDOW_AREA));
    }
    const note = host.note();
    if (note !== null) {
      row.appendChild(noteChipNode(api, note, () => host.dropNote(), host.noteRefused?.() ?? null));
    }
    const seen = new Set<string>();
    for (const attachment of host.attachments()) {
      const key = attachmentKey(attachment);
      if (!seen.has(key)) {
        seen.add(key);
        row.appendChild(attachmentChipNode(api, attachment, () => host.detach(attachment)));
      }
    }
  };

  const render = (): void => {
    renderRow();
    const shown = host.tools?.() ?? true;
    tools.hidden = !shown;
    if (shown) {
      renderPluginChips();
    }
  };

  const stopChips = api.conversations.onComposerChips(() => renderPluginChips());
  // The first draw is the composer's first `render`: the host's getters may read what it builds after this row.

  return {
    row,
    tools,
    render,
    chips: () => {
      const on: ContextChipId[] = [];
      if (host.note() !== null) {
        on.push(NOTE_CHIP);
      }
      if (host.selection() !== null) {
        on.push(SELECTION_CHIP);
      }
      if (!(host.tools?.() ?? true)) {
        return on;
      }
      for (const { chip, state } of api.conversations.composerChips(host.context())) {
        const id = contextChipId(chip.id);
        if (state.on && id !== null) {
          on.push(id);
        }
      }
      return on;
    },
    mentions: mentionCompletion(api, () => host.context(), (attachment) => host.attach(attachment), (query) => host.mentions?.(query) ?? Promise.resolve([])),
    destroy: () => {
      stopChips();
    },
  };
}
