/**
 * What Pia keeps in her memory, under the answer it came from (ADR-0208): a row with the line word for word and *Undo*,
 * or a card that waits for his click. What it says after a click stands in the chat's note.
 */
import type { MessageKey } from '../../../shared/i18n';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, DreyPluginApi, ModelTurn } from '../../../shared/plugin-api/renderer';
import type { ChatMemoryEntry } from '../shared/chat-note.js';
import { MEMORY_IPC, type MemoryPressed, type MemoryRowRef } from '../shared/memory-card.js';
import { cardData } from './card-data.js';
import { el } from './dom.js';
import { buttonOf } from './report-form.js';

export const MEMORY_RENDERER = 'assistant.memory';

export interface MemoryRowData {
  readonly chat: string;
  readonly entry: ChatMemoryEntry;
}

type CardApi = Pick<DreyPluginApi, 'backend' | 'i18n' | 'ui'>;

export function memoryCards({ id, chat, turn }: ModelTurn): ConversationCard[] {
  return turn.tool.flatMap((entry): ConversationCard[] => {
    if (entry.kind !== 'memory') {
      return [];
    }
    const data: MemoryRowData = { chat, entry };
    return [{ id: `${id}.memory-${entry.id}`, kind: 'card', text: entry.text ?? entry.old?.text ?? '', asks: entry.state === 'open', render: { renderer: MEMORY_RENDERER, data } }];
  });
}

/** Kept already, beside the line it may replace. */
const besideOld = ({ state, change }: ChatMemoryEntry): boolean => state === 'open' && change !== undefined;

const canUndo = ({ change }: ChatMemoryEntry): boolean => (change?.kept ?? change?.left) !== undefined;

function titleOf(entry: ChatMemoryEntry): MessageKey {
  const { state, about, text, old } = entry;
  if (state === 'undone') {
    return 'assistant.memory.undone';
  }
  if (state === 'declined') {
    return 'assistant.memory.discarded';
  }
  if (besideOld(entry)) {
    return 'assistant.memory.ask_replace';
  }
  const kept = state === 'kept';
  if (text === undefined) {
    return kept ? 'assistant.memory.forgotten' : 'assistant.memory.ask_forget';
  }
  if (old !== undefined) {
    return kept ? 'assistant.memory.corrected' : 'assistant.memory.ask_correct';
  }
  if (about === 'owner') {
    return kept ? 'assistant.memory.kept_owner' : 'assistant.memory.ask_owner';
  }
  return kept ? 'assistant.memory.kept_project' : 'assistant.memory.ask_project';
}

export class MemoryRows {
  private readonly busy = new Set<string>();
  private readonly problems = new Map<string, string>();

  constructor(private readonly api: CardApi) {}

  renderer(targets: readonly string[]): ConversationCardRenderer {
    return {
      id: MEMORY_RENDERER,
      targets,
      version: (card) => {
        const key = keyOf(refOf(cardData('memory', card)));
        return JSON.stringify([this.busy.has(key), this.problems.get(key) ?? '']);
      },
      draw: (card, context) => this.draw(cardData('memory', card), context),
    };
  }

  private draw(data: MemoryRowData, context: ConversationCardContext): ConversationCardDrawn {
    const { t } = this.api.i18n;
    const { entry } = data;
    const open = entry.state === 'open';
    const box = el('div', open ? 'report-card memory-row' : 'memory-row memory-line');
    const words = el('div', 'memory-words');
    words.append(this.title(entry), ...linesOf(t, entry));
    const problem = this.problems.get(keyOf(refOf(data)));
    if (problem !== undefined && (open || entry.state === 'kept')) {
      const said = el('p', 'report-problem status-error', problem);
      said.setAttribute('role', 'alert');
      words.append(said);
    }
    box.append(...(open ? [] : [this.api.ui.icon('brain')]), words);
    if (open) {
      const actions = el('div', 'view-card-actions');
      const asks = entry.text !== undefined && entry.old !== undefined;
      const keep = this.button(asks ? 'assistant.memory.replace' : entry.text === undefined ? 'assistant.memory.forget' : 'assistant.memory.keep', MEMORY_IPC.keep, data, context);
      keep.classList.add('primary');
      actions.append(
        ...(!besideOld(entry) ? [this.button('assistant.memory.discard', MEMORY_IPC.discard, data, context)] : canUndo(entry) ? [this.button('assistant.memory.undo', MEMORY_IPC.undo, data, context)] : []),
        ...(asks ? [this.button('assistant.memory.keep_both', MEMORY_IPC.both, data, context)] : []),
        keep,
      );
      box.append(actions);
    } else if (entry.state === 'kept' && canUndo(entry)) {
      const undo = this.button('assistant.memory.undo', MEMORY_IPC.undo, data, context);
      undo.className = 'memory-undo';
      box.append(undo);
    }
    return { node: box };
  }

  private title(entry: ChatMemoryEntry): HTMLElement {
    const { t } = this.api.i18n;
    const title = el('div', 'memory-title', t(titleOf(entry)));
    title.setAttribute('role', 'status');
    if (entry.private === true) {
      title.append(el('span', 'memory-private', t('assistant.memory.private')));
    }
    return title;
  }

  private button(label: MessageKey, channel: string, data: MemoryRowData, context: ConversationCardContext): HTMLButtonElement {
    const button = buttonOf(this.api.i18n.t(label), () => void this.press(channel, refOf(data), context));
    button.disabled = this.busy.has(keyOf(refOf(data)));
    return button;
  }

  private async press(channel: string, ref: MemoryRowRef, context: ConversationCardContext): Promise<void> {
    const key = keyOf(ref);
    if (this.busy.has(key)) {
      return;
    }
    this.busy.add(key);
    this.problems.delete(key);
    context.rerender();
    try {
      const pressed = (await this.api.backend.invoke(channel, ref)) as MemoryPressed;
      if (pressed.kind !== 'settled') {
        // Settled somewhere else, the row is read again and says so; still waiting, the line itself has changed.
        this.problems.set(key, pressed.kind === 'failed' ? this.api.i18n.t('assistant.memory.failed', { reason: pressed.error }) : this.api.i18n.t('assistant.memory.gone'));
      }
    } catch (error) {
      this.problems.set(key, this.api.i18n.t('assistant.memory.failed', { reason: ipcErrorMessage(error) }));
    }
    this.busy.delete(key);
    await context.act('reread').catch(() => undefined);
    context.rerender();
  }
}

/** The line, word for word; where one takes another's place, both, by name. */
function linesOf(t: DreyPluginApi['i18n']['t'], { text, old }: ChatMemoryEntry): HTMLElement[] {
  if (text === undefined || old === undefined) {
    return [el('p', 'memory-text', text ?? old?.text ?? '')];
  }
  const list = el('dl', 'ability-input');
  list.append(el('dt', '', t('assistant.memory.old')), el('dd', '', old.text), el('dt', '', t('assistant.memory.new')), el('dd', '', text));
  return [list];
}

const refOf = ({ chat, entry }: MemoryRowData): MemoryRowRef => ({ chat, id: entry.id });
const keyOf = ({ chat, id }: MemoryRowRef): string => JSON.stringify([chat, id]);
