// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../../shared/i18n';
import type { ConversationThreadMeta, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { byLastChange, createChatList } from './chat-list';
import type { TargetController } from './targets';

/**
 * The spec of the req-938 copy `chat-list.ts`, written in req-941 from the Assistant's `chat-list.spec.ts`: the one
 * chat list of every target that lists its chats, newest first by their last change; a row opens its chat through
 * the panel's placement. req-945 B2: a chat may name what it is about and the group it stands under.
 */

interface Row {
  readonly title: string;
  readonly detail: string;
  readonly current: boolean;
  readonly pending: number;
  readonly at: number;
  readonly group: string | null;
  open(): void;
}

const row = (title: string, at: number): Row => ({ title, detail: '', current: false, pending: 0, at, group: null, open: () => undefined });

describe('byLastChange', () => {
  it('puts the chat that changed last on top; a chat without a time stands last, in the order it came', () => {
    expect(byLastChange([row('a', 10), row('none', Number.NaN), row('b', 30), row('c', 10), row('none too', Number.NaN)]).map((r) => r.title)).toEqual(['b', 'a', 'c', 'none', 'none too']);
    expect(byLastChange([])).toEqual([]);
  });
});

const ticketChat: ConversationThreadMeta = { id: 'tickets/_meta/chat/pia/T-0012/a.md', title: 'T-0012 · Add the parser', updatedAt: '2026-11-25T16:00:00.000Z', topic: 'T-0012', pending: 1 };
const dayChat: ConversationThreadMeta = { id: 'tickets/_meta/chat/pia/general/b.md', title: 'Pia', updatedAt: '2026-11-25T10:00:00.000Z' };

function mount(listed: readonly ConversationThreadMeta[] | null, open: { readonly topic: string | null; readonly thread: string | null } | null = null, beside: readonly unknown[] = []) {
  const target = { id: 't.pia', label: 'Pia' };
  const openChat = vi.fn();
  const targets = {
    activeId: () => (open === null ? 'model' : 't.pia'),
    topic: () => open?.topic ?? null,
    thread: () => (open?.thread == null ? null : { id: open.thread }),
    chats: async () => [...(listed === null ? [{ target, chats: [], failed: true }] : [{ target, chats: listed }]), ...beside],
  } as unknown as TargetController;
  const api = {
    i18n,
    ui: { state: (shown: { kind: string; text: string }) => Object.assign(document.createElement('div'), { className: `is-${shown.kind}`, textContent: shown.text }) },
  } as unknown as DreyPluginApi;
  const list = createChatList(api, targets, { onToggle: () => undefined, open: openChat });
  document.body.replaceChildren(list.node);
  list.open();
  const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
  const rows = (): string[][] =>
    Array.from(list.node.querySelectorAll('.assistant-chatlist-row')).map((node) => [
      node.querySelector('.assistant-chatlist-title')?.textContent ?? '',
      node.querySelector('.assistant-chatlist-detail')?.textContent ?? '',
      node.classList.contains('current') ? 'current' : '',
      node.querySelector('.relay-chip')?.textContent ?? '',
    ]);
  return { list, openChat, rows, settled };
}

describe('the base host’s chat list (req-938 copy)', () => {
  it('holds every chat the target lists — a ticket’s chat titled by its ticket — newest first; an open card is a chip', async () => {
    const f = mount([dayChat, ticketChat]);
    await f.settled();
    expect(f.rows()).toEqual([
      ['T-0012 · Add the parser', '2026-11-25 16:00 · Pia', '', '1 open'],
      ['Pia', '2026-11-25 10:00 · Pia', '', ''],
    ]);
    expect(f.list.node.querySelector('.assistant-chatlist-group')).toBeNull();
  });

  it('marks the chat that is open: the target is the active one, on that topic and that thread', async () => {
    const f = mount([ticketChat, dayChat], { topic: 'T-0012', thread: ticketChat.id });
    await f.settled();
    expect(f.rows().map((r) => r[2])).toEqual(['current', '']);
    const other = mount([ticketChat, dayChat], { topic: 'T-0012', thread: 'another.md' });
    await other.settled();
    expect(other.rows().map((r) => r[2])).toEqual(['', '']);
  });

  it('a row opens its chat through the placement and closes the list', async () => {
    const f = mount([ticketChat, dayChat]);
    await f.settled();
    const [ticket, day] = Array.from(f.list.node.querySelectorAll<HTMLButtonElement>('.assistant-chatlist-row'));
    ticket!.click();
    expect(f.openChat).toHaveBeenCalledWith({ holder: 't.pia', topic: 'T-0012', chat: 'tickets/_meta/chat/pia/T-0012/a.md' });
    expect(f.list.isOpen()).toBe(false);
    f.list.open();
    await f.settled();
    Array.from(f.list.node.querySelectorAll<HTMLButtonElement>('.assistant-chatlist-row'))[1]!.click();
    expect(f.openChat).toHaveBeenLastCalledWith({ holder: 't.pia', topic: undefined, chat: 'tickets/_meta/chat/pia/general/b.md' });
    expect(day).toBeDefined();
  });

  it('while the targets list their chats the list says so; nothing at all is the empty state', async () => {
    const loading = mount([]);
    expect(loading.list.node.querySelector('.is-loading')?.textContent).toBe('Loading …');
    await loading.settled();
    expect(loading.list.node.querySelector('.is-empty')?.textContent).toBe('No chats yet.');
  });

  it('req-945 B2: a group stands first under its head, the rest under Other chats; what a chat is about replaces the name', async () => {
    const own: ConversationThreadMeta = { id: 'chats/a.md', title: 'About the plan', updatedAt: '2026-11-20T10:00:00.000Z', group: 'plan', about: '' };
    const bare: ConversationThreadMeta = { id: 'chats/b.md', title: 'Free', updatedAt: '', about: '' };
    const f = mount([dayChat, own, bare]);
    await f.settled();
    expect(Array.from(f.list.node.children).map((node) => (node.classList.contains('assistant-chatlist-group') ? `# ${node.textContent}` : node.querySelector('.assistant-chatlist-title')?.textContent))).toEqual([
      '# plan',
      'About the plan',
      '# Other chats',
      'Pia',
      'Free',
    ]);
    expect(f.rows().map((r) => r[1])).toEqual(['2026-11-20 10:00', '2026-11-25 10:00 · Pia', '']);
  });

  it('req-945 B2: a list that could not be read says so', async () => {
    const f = mount(null);
    await f.settled();
    expect(f.list.node.querySelector('.is-failed')).not.toBeNull();
  });

  it('req-945 B2 (review): no Other chats head without a chat under it', async () => {
    const f = mount([{ id: 'chats/a.md', title: 'About the plan', updatedAt: '', group: 'plan', about: '' }]);
    await f.settled();
    expect(Array.from(f.list.node.querySelectorAll('.assistant-chatlist-group')).map((node) => node.textContent)).toEqual(['plan']);
  });

  it('req-945 B2 (review): a conversation whose chats could not be read is named above the others’ chats', async () => {
    const f = mount([dayChat], null, [{ target: { id: 'x', label: 'Blender' }, chats: [], failed: true }]);
    await f.settled();
    expect(Array.from(f.list.node.children).map((node) => node.textContent)).toEqual(['Couldn’t load the chats of Blender.', expect.stringContaining('Pia')]);
  });
});
