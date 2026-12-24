import { describe, expect, it } from 'vitest';
import type { ConversationTarget, ConversationThread } from '../../../../shared/plugin-api/renderer';
import { hostParts } from './composer-fixtures';
import { memoryStorage } from './draft-storage-fake';
import { DraftWatch } from './draft-watch';
import { chatThread, settle, world } from './draft-world';
import { conversationKeyOf, DraftStore } from './drafts';
import { conversationKeyOn } from './place';
import { createTargetController } from './targets';
import { fixture } from './targets-fixture';
import { targetTurns } from './turn-fake';

/** D-293: a late answer belongs to the move it was asked in, never to the chat on screen by then. `a.md` is open, `b.md` private. */

const A = conversationKeyOf('t.p', 'a.md', '');
const B = conversationKeyOf('t.p', 'b.md', '');

/** The open chat A on screen. */
async function onA() {
  const w = world({ 'b.md': 'private' });
  w.targets.select('t.p', 'T-1');
  w.reads[0]!.resolve(chatThread('a.md'));
  await settle();
  return w;
}

describe('a late answer (D-293)', () => {
  it('a re-read, or a late open, of the chat he left is not what the next one led to', async () => {
    for (const late of ['re-read', 'open'] as const) {
      const w = await onA();
      if (late === 're-read') {
        w.change();
      } else {
        void w.targets.openThread('a.md');
        await settle();
      }
      w.targets.select('t.p', 'T-2');
      w.type('about b');
      w.reads[1]!.resolve(chatThread('a.md', { title: 'A' }));
      await settle();
      expect([w.shown(), w.drafts.text(A), w.targets.thread(), w.stored()]).toEqual(['about b', '', null, []]);
      w.reads[2]!.resolve(chatThread('b.md'));
      await settle();
      expect([conversationKeyOn(w.targets), w.shown(), w.drafts.text(A), w.stored()]).toEqual([B, 'about b', '', []]);
    }
  });

  it('a chat asked for by name is over with the next move: another topic, or a new chat', async () => {
    const w = world({ 'b.md': 'private' });
    void w.targets.openChat('t.p', 'T-1', 'a.md');
    w.targets.select('t.p', 'T-2');
    w.reads[1]!.resolve(chatThread('b.md'));
    await settle();
    w.type('about b');
    w.reads[0]!.resolve(chatThread('newest.md'));
    await settle();
    expect([conversationKeyOn(w.targets), w.drafts.text(A), w.stored()]).toEqual([B, '', []]);
    // The target is not asked to open the chat he no longer wants, which would take it there.
    expect(w.reads).toHaveLength(2);
    void w.targets.openChat('t.p', 'T-1', 'a.md');
    await w.targets.newThread();
    w.type('new words');
    expect([w.shown(), w.drafts.text(A)]).toEqual(['new words', '']);
  });

  it('another chat of the same topic has its own draft from the click on, and the old thread is gone', async () => {
    const w = await onA();
    void w.targets.openThread('b.md');
    expect([conversationKeyOn(w.targets), w.targets.thread()]).toEqual([B, null]);
    w.type('about b');
    await settle();
    w.reads[1]!.resolve(chatThread('b.md'));
    await settle();
    expect([w.drafts.text(A), w.drafts.text(B), w.stored()]).toEqual(['', 'about b', []]);
  });

  it('a new chat whose send and re-read fail is not the chat open before, however much he types', async () => {
    const w = await onA();
    await w.targets.newThread();
    const sending = w.targets.send('hello');
    await settle();
    w.reads[1]!.reject();
    await sending;
    w.change();
    w.reads[2]!.reject();
    await settle();
    for (const text of ['w', 'wo', 'words']) {
      w.type(text);
      w.targets.select('t.p', 'T-1');
      await settle();
    }
    expect([w.shown(), w.drafts.text(A), w.stored()]).toEqual(['words', '', []]);
  });

  it('words typed after a new chat’s message that failed stay in memory, also once he left it and came back', async () => {
    const w = await onA();
    await w.targets.newThread();
    const sending = w.targets.send('hello');
    await settle();
    w.type('about what she read');
    w.reads[1]!.reject();
    await sending;
    w.change();
    w.reads[2]!.resolve(chatThread(null));
    await settle();
    expect([w.shown(), w.stored()]).toEqual(['about what she read', []]);
    w.targets.select('t.p', 'T-2');
    void w.targets.openNew('t.p', 'T-1');
    await settle();
    w.reads.at(-1)!.resolve(chatThread('a.md')); // the topic's newest; then the new chat
    await settle();
    expect([w.shown(), w.stored()]).toEqual(['about what she read', []]);
  });

  it('a message waits until its chat is open, and is not sent into another one he went to meanwhile', async () => {
    const w = await onA();
    void w.targets.openChat('t.p', 'T-2', 'c.md');
    const waiting = w.targets.send('for c');
    await settle();
    w.reads[1]!.resolve(chatThread('b.md')); // the topic's newest: his message is not for that one
    await settle();
    expect(w.reads).toHaveLength(3); // c is being opened, nothing was sent
    w.reads[2]!.resolve(chatThread('c.md'));
    await settle();
    w.reads[3]!.resolve(chatThread('c.md'));
    expect(await waiting).toBe(true);
    void w.targets.openThread('b.md');
    const left = w.targets.send('for b');
    w.targets.select('t.p', 'T-1');
    w.reads.slice(4).forEach((read) => read.resolve(chatThread('a.md')));
    expect(await left).toBe(false);
    await settle();
    expect(w.targets.thread()?.error?.title).toBe('Message not sent: its chat is no longer open.');
  });

  it('a target that cannot begin a new chat answers with the one he left: his words stand there, and are that one’s', async () => {
    const w = await onA();
    (w.targets.active() as { newThread: unknown }).newThread = () => new Promise((resolve) => setTimeout(() => resolve(chatThread('a.md')), 0));
    const beginning = w.targets.newThread();
    w.type('for a new chat');
    await beginning;
    expect([conversationKeyOn(w.targets), w.shown()]).toEqual([A, 'for a new chat']);
  });

  it('a turn that ends in a chat he left and came back to is drawn there', async () => {
    const w = await onA();
    const sending = w.targets.send('hello');
    await settle();
    w.targets.select('t.p', 'T-2');
    void w.targets.openChat('t.p', 'T-1', 'a.md');
    await settle();
    w.reads.slice(2).forEach((read) => read.resolve(chatThread('a.md')));
    await settle();
    w.reads.at(-1)!.resolve(chatThread('a.md'));
    await settle();
    const before = w.reads.length;
    w.reads[1]!.resolve(chatThread('a.md', { title: 'answered' }));
    await sending;
    await settle();
    expect(w.reads).toHaveLength(before + 1);
    w.reads.at(-1)!.resolve(chatThread('a.md', { title: 'answered' }));
    await settle();
    expect(w.targets.thread()?.title).toBe('answered');
  });
});

/** mulberry32: the same numbers for a seed on every machine. */
function numbers(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * below);
  };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 60; i++) {
    await Promise.resolve();
  }
};

/** Where the target is: a chat, the newest of its topic, or a new one; a turn in a new one makes a private chat. */
interface Place {
  readonly topic: string;
  file: string | null;
  readonly begun: boolean;
  sent: boolean;
}

const NEWEST: Readonly<Record<string, string>> = { 'T-1': 'a.md', 'T-2': 'b.md' };

/** A target that keeps every call to the place it began in, and answers when the spec says so. */
function wanderer() {
  const pending: ((ok: boolean) => void)[] = [];
  const changed = new Set<() => void>();
  let place: Place = { topic: 'T-1', file: null, begun: false, sent: false };
  let made = 0;
  const answer = (at: Place, turn = false): Promise<ConversationThread> =>
    new Promise((resolve, reject) =>
      pending.push((ok) => {
        if (!ok) {
          reject(new Error('engine away'));
          return;
        }
        at.file ??= turn && at.begun ? `made-${++made}.md` : at.begun ? null : NEWEST[at.topic]!;
        resolve(chatThread(at.file));
      }),
    );
  const go = (next: Partial<Place>): Promise<ConversationThread> => {
    place = { topic: place.topic, file: null, begun: false, sent: false, ...next };
    return answer(place);
  };
  const target = {
    id: 't.p',
    label: 'Pia',
    thread: () => answer(place),
    topic: () => place.topic,
    setTopic: (topic: string) => go({ topic }),
    open: (file: string) => go({ file }),
    newThread: () => go({ begun: true }),
    send: () => ((place.sent = true), answer(place, true)),
    onThreadChange: (listener: () => void) => (changed.add(listener), () => changed.delete(listener)),
  } as unknown as ConversationTarget;
  return { target, pending, change: () => changed.forEach((listener) => listener()), place: () => place };
}

function wandering(seed: number) {
  const pick = numbers(seed);
  const pia = wanderer();
  const other = { ...pia.target, id: 't.other', topic: undefined, setTopic: undefined, onThreadChange: undefined, thread: () => Promise.resolve(chatThread('o.md')) } as unknown as ConversationTarget;
  const all = [pia.target, other];
  const { api } = fixture();
  (api.conversations as { startTurn: unknown }).startTurn = targetTurns(() => all);
  const targets = createTargetController(api, { ...hostParts(api), targets: () => all });
  const storage = memoryStorage();
  const drafts = new DraftStore({ storage, privacyOf: async (_target, chat) => (chat === 'a.md' || chat === 'o.md' ? 'open' : 'private') });
  new DraftWatch(targets, drafts);
  const sent: string[] = [];
  let words = 0;
  /** The chat he asked for: by name, else what the target's place leads to. */
  let named: string | null = null;
  const isPrivate = (): boolean => {
    if (targets.activeId() !== 't.p') {
      return false;
    }
    const at = pia.place();
    const chat = named ?? at.file ?? (at.begun ? null : NEWEST[at.topic]!);
    return chat === null ? at.sent : chat !== 'a.md';
  };
  const type = (): void => {
    const key = conversationKeyOn(targets);
    drafts.set(key, `${drafts.text(key)}<${++words}${isPrivate() ? 's' : ''}>`);
  };
  const select = (): void => {
    const topic = pick(2) === 0 ? 'T-1' : 'T-2';
    if (pia.place().topic !== topic) {
      named = null;
    }
    targets.select('t.p', topic);
  };
  const steps: (() => void)[] = [
    type,
    type,
    type,
    select,
    () => {
      named = pick(2) === 0 ? 'a.md' : 'b.md';
      void targets.openChat('t.p', pick(2) === 0 ? 'T-1' : 'T-2', named);
    },
    () => {
      named = null;
      void targets.openNew('t.p'); // or the unsent one he left
    },
    () => targets.select('t.other'),
    pia.change,
    () => {
      const key = conversationKeyOn(targets);
      const text = drafts.text(key);
      if (targets.activeId() === 't.p' && text !== '' && !targets.busy()) {
        drafts.set(key, '');
        sent.push(text);
        void targets.send(text);
      }
    },
    ...[true, true, true, false].map((ok) => () => pia.pending.splice(pick(pia.pending.length || 1), 1)[0]?.(ok)),
  ];
  const kept = (): string => [...(drafts as unknown as { readonly texts: ReadonlyMap<string, string> }).texts.values(), ...sent].join('');
  return { step: () => steps[pick(steps.length)]!(), kept, stored: () => [...storage.items.values()].join(''), words: () => words };
}

describe('any order of moves, words, re-reads, failures and late answers (D-293)', () => {
  it('no word typed in or on the way to a private chat reaches the disk, and none is lost or doubled', async () => {
    let written = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const w = wandering(seed);
      for (let step = 1; step <= 150; step++) {
        w.step();
        await flush();
        const at = `seed ${seed}, step ${step}`;
        expect([at, w.stored().match(/<\d+s>/gu)]).toEqual([at, null]);
        const kept = (w.kept().match(/\d+/gu) ?? []).map(Number).sort((a, b) => a - b);
        expect([at, kept]).toEqual([at, Array.from({ length: w.words() }, (_, i) => i + 1)]);
      }
      written += w.stored().length;
    }
    expect(written).toBeGreaterThan(0); // it does write the others
  });
});
