import { describe, expect, it } from 'vitest';
import type { ChatAnnotations } from '../../../../shared/conversation';
import { i18n } from '../../../../shared/i18n';
import type { BaseModelConversation } from './model-conversation';
import { A, B, said, tick, world } from './model-conversation-fake';

describe('a conversation over the base\'s chat notes (req-962)', () => {
  it('sends a message into the open chat with what the responder prepared, shows it while it runs and reads the note as it lands', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const sent = c.ask('  More? ', { data: { selection: 'x' } });
    expect([c.asking(), c.pending(), c.since()]).toEqual([true, 'More?', null]);
    await tick();
    expect(w.asks[0]).toMatchObject({ text: 'More?', document: null, data: { selection: 'x' } });
    expect(w.turns[0]!.turn).toMatchObject({ conversation: { id: A }, text: 'More?', vaults: ['v1'] });
    expect(c.since()).not.toBeNull();
    w.turns[0]!.sink.delta('Par');
    w.turns[0]!.sink.delta('tial');
    expect(c.streaming()?.text).toBe('Partial');
    await w.land('Done.');
    expect(await sent).toBe(true);
    expect([c.asking(), c.pending(), c.streaming(), c.since()]).toEqual([false, null, null, null]);
    expect(w.words(c)).toEqual(['Q of A', 'A of A', 'More?', 'Done.']);
  });

  it('D-293: the turn is for the chat it was asked in, also when its preparing took a while', async () => {
    let ready: () => void = () => undefined;
    const w = world({ prepare: () => new Promise((resolve) => (ready = () => resolve({ parts: { vaults: [] } }))) });
    const c = w.make();
    await c.open(A);
    void c.ask('For A');
    (c as unknown as { chatId: string }).chatId = B; // whatever moved it meanwhile
    ready();
    await tick();
    expect(w.turns[0]!.turn.conversation).toEqual({ id: A });
  });

  it('a responder cannot move the turn to another chat or change its words through the parts', async () => {
    const w = world({ prepare: () => Promise.resolve({ parts: { vaults: [], text: 'other', conversation: { id: B }, turnId: 'x' } as never }) });
    const c = w.make();
    await c.open(A);
    void c.ask('Mine');
    await tick();
    expect([w.turns[0]!.turn.text, w.turns[0]!.turn.conversation, w.turns[0]!.turn.turnId === 'x']).toEqual(['Mine', { id: A }, false]);
  });

  it('a new chat binds to the document it was placed on, one begun with New chat to nothing; each has its own token', async () => {
    const w = world();
    const c = w.make();
    await c.place({ document: 'v1::new.md' });
    const first = c.newChatToken();
    void c.ask('One');
    await tick();
    expect([c.chat(), w.asks[0]?.document]).toEqual([null, 'v1::new.md']);
    await w.land('Ok.', 'chats/new.md');
    expect([c.chat(), c.newChatToken()]).toEqual(['chats/new.md', null]);
    c.startNew();
    expect(c.newChatToken()).not.toBe(first);
    void c.ask('Two');
    await tick();
    expect(w.asks[1]?.document).toBeNull();
  });

  it('a place opens its newest chat, the chat named, or stays where it is when the chats cannot be listed', async () => {
    const w = world();
    const c = w.make();
    await c.place({ document: 'v1::a.md' });
    expect(c.chat()).toBe(A);
    await c.place({ day: '2026-12-16' });
    expect(c.chat()).toBe(B);
    await c.place({ day: '2026-12-16' }, A);
    expect(c.chat()).toBe(A);
    w.on.list = false;
    await c.place({ day: '2026-12-16' });
    expect([c.chat(), c.chatsFailed()]).toEqual([A, true]);
  });

  it('a read overtaken by another open is dropped, its failure too', async () => {
    const w = world();
    const c = w.make();
    const release = w.hold(A);
    void c.open(A);
    await c.open(B);
    await release();
    expect([c.chat(), w.words(c)]).toEqual([B, ['Q of B', 'A of B']]);
    const releaseGone = w.hold('chats/gone.md');
    void c.open('chats/gone.md');
    await c.open(B);
    await releaseGone();
    expect([c.error(), w.words(c)]).toEqual([null, ['Q of B', 'A of B']]);
  });

  it('while the next chat is read the one still drawn takes no answer and no restart: neither reaches the next chat', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const release = w.hold(B);
    void c.open(B);
    expect(w.words(c)).toEqual(['Q of A', 'A of A']);
    expect(await c.ask('An answer', { onScreen: true })).toBe(false);
    expect(await c.rewind(`${A}#t0`)).toBeNull();
    await release();
    expect([w.turns.length, w.truncated]).toEqual([0, []]);
    expect(await c.rewind(`${A}#t0`)).toBeNull();
    expect((await c.rewind(`${B}#t1`))?.text).toBe('Q of B');
    expect(w.truncated).toEqual([`${B}@0`]);
  });

  it('a message the chat has not is no restart, and none is while a turn runs; no chat is opened then either', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    expect(await c.rewind(`${A}#t9`)).toBeNull();
    void c.ask('Runs');
    expect(await c.rewind(`${A}#t0`)).toBeNull();
    await c.open(B);
    c.startNew();
    expect([c.chat(), w.truncated, await c.ask('Second')]).toEqual([A, [], false]);
  });

  it('Stop while the message is prepared sends nothing; while it runs it ends the turn; both say so quietly', async () => {
    let go: () => void = () => undefined;
    const w = world({ prepare: () => new Promise((resolve) => (go = () => resolve({ parts: { vaults: [] } }))) });
    const c = w.make();
    const first = c.ask('Early');
    c.stop();
    go();
    expect([await first, w.turns.length, c.notice(), c.error()]).toEqual([false, 0, 'Generation cancelled.', null]);
    const stop = new AbortController();
    const second = c.ask('Late', { signal: stop.signal });
    go();
    await tick();
    stop.abort();
    expect([await second, w.turns.length, c.notice()]).toEqual([false, 1, 'Generation cancelled.']);
  });

  it('a failed turn, a chat out of the folder and the model switched off are the error line; `say` clears it', async () => {
    const w = world();
    const c = w.make();
    const failed = c.ask('Hi');
    await tick();
    w.turns[0]!.end({ text: '', error: 'provider down' });
    expect([await failed, c.error()]).toEqual([false, 'provider down']);
    await c.open('chats/gone.md');
    expect(c.error()).toBe(i18n.t('conversation.chat.not_in_folder'));
    c.say({});
    expect(c.error()).toBeNull();
    w.on.llm = false;
    expect([await c.ask('Hi'), c.error()]).toEqual([false, 'Language models are off.']);
  });

  it('says what was left out: the preparing\'s words, or the landing\'s in their place, then what main refused', async () => {
    let landing: { notice?: string } = {};
    const w = world({ prepare: () => Promise.resolve({ parts: { vaults: [] }, notice: 'Skipped one.' }), landed: () => Promise.resolve(landing) });
    const c = w.make();
    void c.ask('One');
    await tick();
    await w.land('Ok.', A, { refused: [{ path: '.env', reason: 'secret' }] });
    expect(c.notice()).toBe(`Skipped one. ${i18n.t('conversation.attachment.refused.secret', { path: '.env' })}`);
    landing = { notice: 'No context.' };
    void c.ask('Two');
    await tick();
    await w.land('Ok.');
    expect(c.notice()).toBe('No context.');
  });

  it('reads the chat again when another conversation wrote into it, not while its own turn runs and not once disposed', async () => {
    const w = world();
    const [one, two] = [w.make(), w.make()];
    await one.open(A);
    await two.open(A);
    void one.ask('From one');
    await tick();
    await w.land('Yes.');
    expect(w.words(two)).toEqual(['Q of A', 'A of A', 'From one', 'Yes.']);
    two.dispose();
    void one.ask('Again');
    await tick();
    await w.land('Yes.');
    expect([two.view(), await two.ask('Late')]).toEqual([null, false]);
  });

  it('a disposed conversation stops its running turn', async () => {
    const w = world();
    const c = w.make();
    const running = c.ask('Hi');
    await tick();
    c.dispose();
    expect(await running).toBe(false);
  });

  it('a written turn counts as sent whatever fails after it: the line says so, the words do not come back', async () => {
    const w = world({ landed: () => Promise.reject(new Error('no comments there')) });
    const c = w.make();
    await c.open(A);
    const sent = c.ask('One');
    await tick();
    await w.land('Yes.', A, { refused: [{ path: '.env', reason: 'secret' }] });
    expect([await sent, c.error(), c.asking()]).toEqual([true, 'no comments there', false]);
    expect(c.notice()).toContain('.env');
    expect(w.words(c)).toEqual(['Q of A', 'A of A', 'One', 'Yes.']);
    const renamed = c.ask('Two');
    await tick();
    w.turns[1]!.end({ text: 'ok', conversationId: 'chats/renamed.md' });
    expect([await renamed, c.error()]).toEqual([true, i18n.t('conversation.chat.not_in_folder')]);
  });

  it('a prepare that rejects, or names no vaults, sends nothing and says why', async () => {
    let parts: () => Promise<never> = () => Promise.reject(new Error('the vaults could not be read'));
    const w = world({ prepare: () => parts() });
    const c = w.make();
    expect([await c.ask('One'), c.error()]).toEqual([false, 'the vaults could not be read']);
    parts = () => Promise.resolve({ parts: { web: true } } as never);
    expect([await c.ask('Two'), c.error()]).toEqual([false, i18n.t('conversation.model.no_vaults')]);
    expect([w.turns.length, c.asking()]).toEqual([0, false]);
  });

  it('Stop ends a prepare that hangs: the chat is free again, its late result goes nowhere', async () => {
    const late: ((value: never) => void)[] = [];
    const w = world({ prepare: () => new Promise((resolve) => late.push(resolve)) });
    const c = w.make();
    const sent = c.ask('Hangs');
    c.stop();
    expect([await sent, c.asking(), c.notice()]).toEqual([false, false, 'Generation cancelled.']);
    await c.open(A);
    late[0]!({ parts: { vaults: [] }, notice: 'late' } as never);
    await tick();
    expect([w.turns.length, c.chat(), c.notice()]).toEqual([0, A, null]);
  });

  it('a chat the owner opens stands over a place still listing the chats', async () => {
    const w = world();
    const c = w.make();
    const placed = c.place({ day: '2026-12-16' });
    await c.open(A);
    await placed;
    expect([c.chat(), w.words(c)]).toEqual([A, ['Q of A', 'A of A']]);
  });

  it('a restart is heard by the others: they read the cut chat, and cut nothing until they have', async () => {
    const w = world();
    const [one, two] = [w.make(), w.make()];
    w.notes.set(A, [...w.notes.get(A)!, said('user', 'Second'), said('assistant', 'Yes.')]);
    await one.open(A);
    await two.open(A);
    const release = w.hold(A);
    const cut = one.rewind(`${A}#t2`);
    await tick();
    expect(await two.rewind(`${A}#t2`)).toBeNull();
    await release();
    expect((await cut)?.text).toBe('Second');
    expect(w.words(two)).toEqual(['Q of A', 'A of A']);
    expect(w.truncated).toEqual([`${A}@2`]);
  });

  it('a write heard of while the note is being read is not lost: what was read is drawn, acted on only once read again', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const sent = c.ask('More?');
    await tick();
    const settle = w.hold(A);
    await w.land('Yes.');
    // Another conversation cuts the chat while this one still reads the note its own turn was written into.
    w.landed.forEach((listener) => listener(A, 'another'));
    const settled = settle();
    const reread = w.hold(A); // the read that must follow
    await settled;
    expect([await sent, w.words(c)?.length]).toEqual([true, 4]);
    expect(await c.rewind(`${A}#t2`)).toBeNull();
    w.notes.set(A, w.notes.get(A)!.slice(0, 2));
    await reread();
    expect(w.words(c)).toEqual(['Q of A', 'A of A']);
    expect([(await c.rewind(`${A}#t0`))?.text, w.truncated]).toEqual(['Q of A', [`${A}@0`]]);
  });

  it('a turn whose chat nobody names is sent, and the error line says so in the words of the catalog', async () => {
    const w = world();
    const c = w.make();
    const sent = c.ask('Hi');
    await tick();
    w.turns[0]!.end({ text: 'Hello.' });
    expect([await sent, c.error()]).toEqual([true, i18n.t('conversation.model.no_chat')]);
  });

  it('a chat opened while another is being cut stands: the cut one is not drawn over it', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const cut = c.rewind(`${A}#t0`);
    await c.open(B);
    expect((await cut)?.text).toBe('Q of A');
    await tick();
    expect([c.chat(), w.words(c)]).toEqual([B, ['Q of B', 'A of B']]);
  });

  it('a chat another wrote into while this one ran and was stopped is read again', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const running = c.ask('Mine');
    await tick();
    w.notes.set(A, [...w.notes.get(A)!, said('user', 'Theirs')]);
    w.landed.forEach((listener) => listener(A));
    c.stop();
    await running;
    await tick();
    expect(w.words(c)).toEqual(['Q of A', 'A of A', 'Theirs']);
  });

  it('of two reads of one chat the later one stands, whichever comes last', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const release = w.hold(A);
    w.landed.forEach((listener) => listener(A));
    w.notes.set(A, [said('user', 'Older')]);
    const older = release;
    w.hold(A);
    const newer = w.hold(A);
    w.landed.forEach((listener) => listener(A));
    w.notes.set(A, [said('user', 'Newer')]);
    await newer();
    w.notes.set(A, [said('user', 'Older')]);
    await older();
    expect(w.words(c)).toEqual(['Newer']);
  });

  it('is drawn at once; what the responder keeps apart joins later, never in another chat', async () => {
    const w = world();
    const manifests = { x: {} } as unknown as ChatAnnotations['manifests'];
    let answer: (value: ChatAnnotations) => void = () => undefined;
    w.on.annotations = (chat) => (chat === A ? new Promise((resolve) => (answer = resolve)) : Promise.reject(new Error('down')));
    const c = w.make();
    await c.open(A);
    expect(c.view()?.manifests).toBeUndefined();
    answer({ manifests: manifests! });
    await tick();
    expect(c.view()?.manifests).toEqual(manifests);
    await c.open(A);
    expect(c.view()?.manifests).toEqual(manifests); // what is drawn from them does not blink while they are read again
    const late = answer;
    await c.open(B);
    late({ manifests: manifests! });
    await tick();
    expect(c.view()?.manifests).toBeUndefined();
  });
});

describe('a restart and a written turn against the note as main finds it (D-313, D-314)', () => {
  it('D-313: a restart of a note shifted elsewhere cuts nothing, reads the note again and says so; the words stay', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    // A sync put an exchange before the one on screen, and nobody in this window heard of it.
    w.notes.set(A, [said('user', 'Synced'), said('assistant', 'Elsewhere'), ...w.notes.get(A)!]);
    expect(await c.rewind(`${A}#t1`)).toBeNull();
    expect([w.truncated, w.words(c), c.notice()]).toEqual([[], ['Synced', 'Elsewhere', 'Q of A', 'A of A'], i18n.t('conversation.model.moved')]);
    expect((await c.rewind(`${A}#t2`))?.text).toBe('Q of A');
    expect([w.truncated, c.notice()]).toEqual([[`${A}@2`], null]);
  });

  it("D-313's review: a restart sends every turn it shows from there, so turns written after them are not cut", async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    // Another window answered a further message; this one still shows the first exchange only.
    w.notes.set(A, [...w.notes.get(A)!, said('user', 'Later'), said('assistant', 'Later answer')]);
    expect(await c.rewind(`${A}#t0`)).toBeNull();
    expect([w.truncated, w.words(c), c.notice()]).toEqual([[], ['Q of A', 'A of A', 'Later', 'Later answer'], i18n.t('conversation.model.moved')]);
  });

  it('D-314: what failed after the write is said beside the answer; the message counts as sent', async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const sent = c.ask('More?');
    await tick();
    await w.land('Done.', A, { afterWrite: [{ step: 'manifest', reason: 'disk full' }] });
    const manifest = `${i18n.t('conversation.after_write.manifest')}: disk full`;
    expect([await sent, c.error()]).toEqual([true, i18n.t('conversation.model.after_write', { reason: manifest })]);
    const failed = c.ask('Again?');
    await tick();
    await w.land('Twice.', A, { error: 'the manifest store is gone' });
    const other = `${i18n.t('conversation.after_write.other')}: the manifest store is gone`;
    expect([await failed, c.error(), w.words(c)?.at(-1)]).toEqual([true, i18n.t('conversation.model.after_write', { reason: other }), 'Twice.']);
  });

  it("D-314's review: a written turn beats a late Stop, and an error beside its failed steps keeps both", async () => {
    const w = world();
    const c = w.make();
    await c.open(A);
    const late = c.ask('Stopped late?');
    await tick();
    await w.land('Written.', A, { cancelled: true });
    expect([await late, c.error(), w.words(c)?.at(-1)]).toEqual([true, null, 'Written.']);
    const both = c.ask('Both?');
    await tick();
    await w.land('Again written.', A, { afterWrite: [{ step: 'seen-document', reason: 'no space left' }], error: 'gone' });
    const reason = `${i18n.t('conversation.after_write.seen_document')}: no space left; ${i18n.t('conversation.after_write.other')}: gone`;
    expect([await both, c.error()]).toEqual([true, i18n.t('conversation.model.after_write', { reason })]);
  });
});
