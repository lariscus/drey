import { describe, expect, it } from 'vitest';
import { DraftStore } from './drafts';
import { ChatPlace, conversationKeyOn } from './place';
import type { TargetController } from './targets';

/** req-945 B2: where the panel's chat is — placed once at the start (req-697, D3), moved on purpose, one step back (req-693, D30). */
function fixture(holder: string | null) {
  let day = holder;
  let on = { id: 'model', thread: null as string | null, fresh: 0 };
  let busy = false;
  const calls: string[] = [];
  /** What became of the chats without an id, by their numbers. */
  const made = new Map<number, { readonly id: string | null; readonly isNew: boolean }>();
  const move = (id: string, thread: string | null, fresh = 0): Promise<void> => {
    on = { id, thread, fresh };
    return Promise.resolve();
  };
  const targets = {
    activeId: () => on.id,
    thread: () => (on.thread === null ? null : { id: on.thread }),
    chat: () => ({ no: on.fresh, id: on.id === 'model' ? null : on.thread, work: '', isNew: on.thread === null, mayStay: on.thread === null }),
    opened: (no: number) => made.get(no) ?? null,
    busy: () => busy,
    dayHolder: () => day,
    select: (id: string) => (calls.push(`select ${id}`), void move(id, `${id}-today`)),
    request: (id: string) => (calls.push(`request ${id}`), void move(id, `${id}-today`)),
    openChat: (id: string, thread: string | null) => (calls.push(`open ${id} ${thread}`), move(id, thread)),
    openNew: (id: string) => (calls.push(`new ${id}`), move(id, null, 7)),
    newThread: () => (calls.push('new here'), move(on.id, null, 8)),
  } as unknown as TargetController;
  const drafts = new DraftStore();
  return { place: new ChatPlace(targets, drafts), targets, drafts, calls, made, setDay: (id: string) => (day = id), setBusy: (next: boolean) => (busy = next) };
}

describe('the placement of the panel (req-945 B2)', () => {
  it('starts on the general chat and moves to the day once its holder comes, while nobody began', () => {
    const f = fixture('assistant.chat');
    f.place.start();
    f.place.start();
    f.setDay('t.mc');
    f.place.start();
    f.place.start();
    expect(f.calls).toEqual(['select assistant.chat', 'select t.mc']);
  });

  it('stays where he began: a message sent, words typed, a turn running, a move of his own', async () => {
    const began: ((f: ReturnType<typeof fixture>) => void)[] = [
      (f) => f.place.sent(),
      (f) => f.drafts.set(conversationKeyOn(f.targets), 'half a question'),
      (f) => f.setBusy(true),
      (f) => void f.place.go({ holder: 'assistant.chat', chat: 'chats/x.md' }),
    ];
    for (const begin of began) {
      const f = fixture('assistant.chat');
      f.place.start();
      begin(f);
      f.setDay('t.mc');
      f.place.start();
      expect(f.targets.activeId()).toBe('assistant.chat');
    }
  });

  it('opens a target as it is, one chat, or a new one', async () => {
    const f = fixture('t.mc');
    f.place.start();
    await f.place.go({ holder: 't.mc' });
    await f.place.go({ holder: 'assistant.chat', chat: 'chats/x.md' });
    await f.place.go({ holder: 'assistant.chat', chat: null });
    expect(f.calls.slice(1)).toEqual(['request t.mc', 'open assistant.chat chats/x.md', 'new assistant.chat']);
  });

  it('leads one step back to the chat he came from, then the arrow goes', async () => {
    const f = fixture('t.mc');
    f.place.start();
    expect(f.place.previous()).toBeNull();
    await f.place.go({ holder: 'assistant.chat', chat: 'chats/x.md' });
    expect(f.place.previous()).toMatchObject({ holder: 't.mc', thread: 't.mc-today' });
    await f.place.back();
    expect([f.calls.at(-1), f.place.previous()]).toEqual(['open t.mc t.mc-today', null]);
  });

  it('back to a chat he left unsent is a new chat of its target, which takes its words; the arrow goes', async () => {
    const f = fixture('assistant.chat');
    f.place.start();
    await f.place.fresh();
    f.made.set(8, { id: null, isNew: true });
    await f.place.go({ holder: 't.mc' });
    expect(f.place.previous()).toMatchObject({ holder: 'assistant.chat', thread: null });
    await f.place.back();
    expect([f.calls.at(-1), f.place.previous()]).toEqual(['new assistant.chat', null]);
  });

  it('back to a new chat a message has made a chat by now opens that chat', async () => {
    const f = fixture('assistant.chat');
    f.place.start();
    await f.place.fresh();
    await f.place.go({ holder: 't.mc' });
    f.made.set(8, { id: 'chats/made.md', isNew: false });
    await f.place.back();
    expect(f.calls.at(-1)).toBe('open assistant.chat chats/made.md');
  });
});
