/**
 * The base host's one chat list (req-693, req-938): every chat of every target that lists its chats, newest first. A
 * chat that names a group (SDK 1.174: the Assistant's chats about the open document) stands under that head first, the
 * rest follows under *Other chats*.
 */
import type { ConversationTarget, ConversationThreadMeta, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { el } from './dom';
import type { ChatWish } from './place';
import type { ListedChats, TargetController } from './targets';

export interface ChatList {
  readonly node: HTMLElement;
  isOpen(): boolean;
  toggle(): void;
  /** Opens it (a no-op when open). */
  open(): void;
  close(): void;
  /** Redraws the rows while open. */
  render(): void;
}

/** `2026-11-04T10:15` -> `2026-11-04 10:15`; the list reads newest first, so the stamp stays plain. */
const stampOf = (iso: string | null): string => (iso ?? '').slice(0, 16).replace('T', ' ');

/** One row of the list, whichever side it comes from. */
interface Row {
  readonly title: string;
  readonly detail: string;
  readonly current: boolean;
  readonly pending: number;
  /** When it last changed; NaN while unknown (it then stands last). */
  readonly at: number;
  /** The head it stands under; null: the one list. */
  readonly group: string | null;
  open(): void;
}

/** What the list calls: the panel draws again when it opens or closes, and opens the chat picked. */
export interface ChatListHost {
  onToggle(): void;
  open(wish: ChatWish): void;
}

/** Newest first by their last change; a row without a time stands last, in the order it came. */
export function byLastChange(rows: readonly Row[]): Row[] {
  const unknown = (row: Row): number => (Number.isNaN(row.at) ? 1 : 0);
  return rows
    .map((entry, order) => ({ entry, order }))
    .sort((a, b) => unknown(a.entry) - unknown(b.entry) || b.entry.at - a.entry.at || a.order - b.order)
    .map((sorted) => sorted.entry);
}

/** The chats a target lists, as rows; a ticket's chat is titled by its ticket already (the target words it). */
function targetRows(target: ConversationTarget, metas: readonly ConversationThreadMeta[], targets: TargetController, open: (wish: ChatWish) => void): Row[] {
  const onIt = targets.activeId() === target.id;
  const topic = targets.topic() ?? null;
  const thread = targets.thread()?.id ?? null;
  return metas.map((meta) => ({
    title: meta.title,
    detail: [stampOf(meta.updatedAt), meta.about ?? target.label].filter((part) => part !== '').join(' · '),
    current: onIt && topic === (meta.topic ?? null) && thread === meta.id,
    pending: meta.pending ?? 0,
    at: Date.parse(meta.updatedAt),
    group: meta.group ?? null,
    open: () => open({ holder: target.id, topic: meta.topic, chat: meta.id }),
  }));
}

export function createChatList(api: DreyPluginApi, targets: TargetController, host: ChatListHost): ChatList {
  const node = el('div', 'assistant-chatlist');
  node.hidden = true;
  let open = false;
  let listed: readonly ListedChats[] = [];
  let loaded = false;

  const close = (): void => {
    if (open) {
      open = false;
      node.hidden = true;
      host.onToggle();
    }
  };

  const row = (entry: Row): HTMLElement => {
    const item = el('button', 'assistant-chatlist-row' + (entry.current ? ' current' : '')) as HTMLButtonElement;
    item.type = 'button';
    if (entry.current) {
      item.setAttribute('aria-current', 'true');
    }
    const head = el('span', 'assistant-chatlist-head');
    head.appendChild(el('span', 'assistant-chatlist-title', entry.title));
    if (entry.pending > 0) {
      head.appendChild(el('span', 'relay-chip', api.i18n.t('conversation.history.open_cards', { count: entry.pending })));
    }
    item.append(head, el('span', 'assistant-chatlist-detail', entry.detail));
    item.title = entry.title;
    item.addEventListener('click', () => {
      entry.open();
      close();
    });
    return item;
  };

  const render = (): void => {
    if (!open) {
      return;
    }
    node.textContent = '';
    const rows = listed.flatMap(({ target, chats: metas }) => targetRows(target, metas, targets, (wish) => host.open(wish)));
    if (rows.length > 0) {
      // A conversation whose chats could not be read is named beside those that list theirs.
      listed.filter((one) => one.failed === true).forEach((one) => node.appendChild(el('div', 'assistant-chatlist-failed', api.i18n.t('conversation.history.failed_of', { name: one.target.label }))));
    }
    const groups = [...new Set(rows.flatMap((entry) => (entry.group === null ? [] : [entry.group])))];
    for (const group of groups) {
      node.appendChild(el('div', 'assistant-chatlist-group', group));
      byLastChange(rows.filter((entry) => entry.group === group)).forEach((entry) => node.appendChild(row(entry)));
    }
    if (groups.length > 0 && rows.some((entry) => entry.group === null)) {
      node.appendChild(el('div', 'assistant-chatlist-group', api.i18n.t('conversation.history.other')));
    }
    byLastChange(rows.filter((entry) => entry.group === null)).forEach((entry) => node.appendChild(row(entry)));
    if (rows.length === 0) {
      node.appendChild(api.ui.state(emptyState()));
    }
  };

  /** What an empty list says: it loads, it could not be read, or there is none. */
  const emptyState = (): { readonly kind: 'loading' | 'failed' | 'empty'; readonly text: string } => {
    if (!loaded) {
      return { kind: 'loading', text: api.i18n.t('conversation.history.loading') };
    }
    return listed.some((one) => one.failed === true) ? { kind: 'failed', text: api.i18n.t('conversation.history.failed') } : { kind: 'empty', text: api.i18n.t('conversation.history.empty') };
  };

  const load = (): void => {
    loaded = false;
    void targets.chats().then((found) => {
      listed = found;
      loaded = true;
      render();
    });
  };

  const show = (): void => {
    listed = [];
    load();
    render();
    host.onToggle();
  };

  node.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  });

  return {
    node,
    isOpen: () => open,
    toggle: () => {
      open = !open;
      node.hidden = !open;
      if (open) {
        show();
        return;
      }
      host.onToggle();
    },
    open: () => {
      if (!open) {
        open = true;
        node.hidden = false;
        show();
      }
    },
    close,
    render,
  };
}
