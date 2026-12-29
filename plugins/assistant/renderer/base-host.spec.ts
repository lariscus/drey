// @vitest-environment jsdom
import { afterEach, beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { ConversationTarget, ConversationThread } from '../../../shared/plugin-api/renderer';
import { askOfTurn } from '../shared/ask-turn';
import { assistantWorld, chatNote, doc, settle, type WorldOptions } from './base-host-fixtures';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec stands in for the host
import { withResizeObserver } from '../../../src/app/conversation/host/composer-fixtures';

/**
 * req-945 B2: the Assistant's chat drawn by the base host — the plugin as it ships, the host as it runs, the turn as
 * main receives it. Each case is a line of the behaviour the Assistant's own panel had.
 */
withResizeObserver({ beforeAll, afterAll });

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
  document.body.textContent = '';
});

async function start(options: WorldOptions = {}) {
  const w = assistantWorld(options);
  stop = w.stop;
  w.mount();
  await settle();
  return w;
}

const today = new Date();
const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const stamp = `${day}T12:00:00`;
const ALPHA = `chats/${day}-a.md`;

/** A conversation of another plugin that keeps a day and takes a guest's parts. */
function pia() {
  const sends: { text: string; options: unknown }[] = [];
  const thread: ConversationThread = { id: 'day-1', title: 'Today', messages: [{ id: 'm', role: 'agent', text: 'Morning.' }] };
  const target = {
    id: 'tickets.mc',
    label: 'Pia',
    dayTopic: 'day',
    guestParts: true,
    stops: true,
    thread: () => Promise.resolve(thread),
    send: (text: string, options: unknown) => (sends.push({ text, options }), Promise.resolve(thread)),
    act: () => Promise.resolve(thread),
    newThread: () => Promise.resolve({ ...thread, id: null, messages: [] }),
    open: () => Promise.resolve(thread),
  } as unknown as ConversationTarget;
  return { target, sends };
}

describe('req-945 B2: the Assistant in the base host', () => {
  it("opens on today's newest chat with its head and tab title; without one, on an empty chat", async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp), 'chats/old.md': chatNote('Old', '2026-01-01T10:00:00') } });
    expect([w.shows('A of Alpha'), w.title.textContent, w.tabTitle()]).toEqual([true, 'Pia', 'Alpha']);
    expect(w.body.classList.contains('on-target')).toBe(false);
    w.stop();
    document.body.textContent = '';
    const empty = await start();
    expect([empty.shows('A of'), empty.tabTitle()]).toEqual([false, null]);
  });

  it('sends the note, the selection with its file, and the vaults by name; the text the editor holds is bound by the base', async () => {
    const open = [doc('notes/plan.md', { buffer: 'Unsaved words.', dirty: true, selection: { text: 'words' } })];
    const w = await start({ open });
    expect(w.chips()).toEqual(['chip selection', 'chip note']);
    await w.ask('What is this?');
    expect(w.started).toHaveLength(1);
    const { responderId, turn } = w.started[0]!;
    expect(responderId).toBe('assistant');
    expect(turn).toMatchObject({ text: 'What is this?', conversation: { id: null }, note: { path: 'notes/plan.md', vaultId: 'v1', text: 'Unsaved words.' }, vaults: ['v1', 'v2'] });
    expect(turn.blocks?.find((block) => block.source === 'base.selection')?.subject).toEqual({ path: 'notes/plan.md', text: 'words', vaultId: 'v1' });
    await w.started[0]!.answer('It is a plan.');
    expect([w.shows('It is a plan.'), w.typed(), w.chips()]).toEqual([true, '', ['chip selection', 'chip note']]);
    await w.ask('And then?');
    expect(w.started[1]?.turn.conversation.id).toBe('chats/new-1.md');
  });

  it('× on the chips leaves the note and the selection out; the turn still reaches every vault (no Vault chip, owner 2026-12-20)', async () => {
    const w = await start({ open: [doc('notes/plan.md', { selection: { text: 'words' } })] });
    w.body.querySelectorAll<HTMLElement>('.composer-chips .chip button').forEach((button) => button.click());
    await settle();
    w.body.querySelectorAll<HTMLElement>('.composer-chips .chip button').forEach((button) => button.click());
    await settle();
    expect(w.chips()).toEqual([]);
    await w.ask('Alone');
    const { turn } = w.started[0]!;
    expect([turn.note, turn.vaults, turn.blocks?.some((block) => block.source === 'base.selection')]).toEqual([undefined, ['v1', 'v2'], false]);
  });

  it('offers to build only where somebody takes orders: another conversation beside this chat is no crew', async () => {
    const blender = { id: 'blender-bridge.scene', label: 'Blender', thread: () => ({ id: null, title: '', messages: [], busy: false }), subscribe: () => () => undefined } as unknown as ConversationTarget;
    const alone = await start({ others: [blender] });
    await alone.select(null);
    await alone.ask('Build it');
    expect(askOfTurn(alone.started[0]!.turn).crew).toBeUndefined();
  });

  it('says nothing of tickets without the plugin that has them, and hands on its sentence with it', async () => {
    const without = await start();
    await without.ask('Make a ticket');
    expect(askOfTurn(without.started[0]!.turn)).not.toHaveProperty('crewAnswer');
    const notSetUp = await start({ workAnswer: 'Start the service.' });
    await notSetUp.ask('Make a ticket');
    expect(askOfTurn(notSetUp.started[0]!.turn)).toMatchObject({ crew: 'absent', crewAnswer: 'Start the service.' });
  });

  it('offers to build where the crew is set up', async () => {
    const w = await start({ crew: true, workAnswer: 'Open the panel.' });
    await w.ask('Build it');
    expect(askOfTurn(w.started[0]!.turn).crew).toBe('elsewhere');
    expect(askOfTurn(w.started[0]!.turn).crewAnswer).toBe('Open the panel.');
  });

  it('Stop cancels the turn and says so quietly; a failed one gives the words back with its reason in the chat', async () => {
    const w = await start();
    await w.ask('Long one');
    expect(w.button().classList.contains('stop')).toBe(true);
    w.button().click();
    await settle();
    expect(w.cancelled).toEqual([w.started[0]!.turn.turnId]);
    expect(w.button().classList.contains('stop')).toBe(false);
    w.type('');
    await w.ask('Another');
    await w.started[1]!.fail('provider down');
    expect([w.typed(), w.shows('provider down')]).toEqual(['Another', true]);
  });

  it('queues what he sends while it answers, and sends it after (req-464)', async () => {
    const w = await start();
    await w.ask('First');
    await w.ask('Second');
    expect([w.started.length, w.chips().some((one) => one.includes('queued'))]).toEqual([1, true]);
    await w.started[0]!.answer();
    expect(w.started.map((one) => one.turn.text)).toEqual(['First', 'Second']);
    expect(w.started[1]?.turn.conversation.id).toBe('chats/new-1.md');
  });

  it('New chat, the list, and the arrow back (req-693)', async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp), 'chats/b.md': chatNote('Beta', '2026-01-01T10:00:00', 'v1::notes/plan.md') }, open: [doc('notes/plan.md')] });
    const back = w.actions.querySelector<HTMLElement>('.chat-back')!;
    expect(back.hidden).toBe(true);
    w.actions.querySelector<HTMLElement>('.chat-new')!.click();
    await settle();
    expect([w.shows('A of Alpha'), back.hidden]).toEqual([false, false]);
    back.click();
    await settle();
    expect([w.shows('A of Alpha'), back.hidden]).toEqual([true, true]);
    w.actions.querySelector<HTMLElement>('.chat-switch')!.click();
    await settle();
    expect([...w.body.querySelectorAll('.assistant-chatlist-group, .assistant-chatlist-title')].map((node) => node.textContent)).toEqual(['plan', 'Beta', 'Other chats', 'Alpha']);
    w.body.querySelector<HTMLElement>('.assistant-chatlist-row')!.click();
    await settle();
    expect([w.shows('A of Beta'), w.title.textContent]).toEqual([true, 'Pia · plan']);
  });

  it("opens on Pia's own chats though another plugin keeps a day; led to that one, the door leads back to the open document's chat (req-813)", async () => {
    const her = pia();
    const w = await start({ others: [her.target], notes: { 'chats/b.md': chatNote('Beta', '2026-01-01T10:00:00', 'v1::notes/plan.md') }, open: [doc('notes/plan.md')] });
    expect([w.shows('Morning.'), w.body.classList.contains('on-target')]).toEqual([false, false]);
    await w.lead('tickets.mc');
    expect([w.shows('Morning.'), w.title.textContent, w.body.classList.contains('on-target')]).toEqual([true, 'Pia · Today', true]);
    const door = w.body.querySelector<HTMLElement>('.assistant-door')!;
    expect([door.hidden, door.querySelector('.assistant-door-name')?.textContent]).toEqual([false, 'plan.md']);
    door.querySelector<HTMLElement>('button')!.click();
    await settle();
    expect([w.shows('A of Beta'), door.hidden, w.body.classList.contains('on-target')]).toEqual([true, true, false]);
  });

  it("the composer of another plugin's conversation carries the open note's chip, and a message goes to that one", async () => {
    const her = pia();
    const w = await start({ others: [her.target], open: [doc('notes/plan.md')] });
    await w.lead('tickets.mc');
    expect(w.chips()).toEqual(['chip note']);
    await w.ask('About this');
    expect([her.sends.map((one) => one.text), w.started.length]).toEqual([['About this'], 0]);
  });

  it("over the day of another plugin the document's chats ride as reference while its chip is on (req-813)", async () => {
    const her = pia();
    const w = await start({ others: [her.target], notes: { 'chats/b.md': chatNote('Beta', '2026-01-01T10:00:00', 'v1::notes/plan.md') }, open: [doc('notes/plan.md')] });
    await w.lead('tickets.mc');
    await w.ask('About this');
    expect(w.drafts.at(-1)).toMatchObject({ on: ['assistant.document-chats'], options: { 'assistant.document-chats': [{ path: 'chats/b.md', title: 'Beta' }] } });
    w.body.querySelector<HTMLElement>('.composer-chips .chip button')!.click();
    await settle();
    await w.ask('Alone');
    // Nothing is on any more, so nothing new was gathered for it.
    expect(w.drafts.filter((draft) => draft.text === 'Alone' && draft.on.length > 0)).toEqual([]);
  });

  it('Replay rewinds the chat and puts the question into the composer (req-374)', async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp) } });
    const target = w.targets().find((one) => one.id === 'assistant.chat')!;
    const question = (await target.thread()).messages.find((message) => message.role === 'user')!;
    const replay = question.actions!.find((action) => action.id !== 'copy')!;
    await target.actOnMessage!(question.id, replay.id);
    await settle();
    expect([w.typed(), w.shows('A of Alpha')]).toEqual(['Q of Alpha', false]);
  });

  it('a new chat on a note (New concept) shows the panel there and sends the opening at once, bound to the note', async () => {
    const her = pia();
    const w = await start({ others: [her.target], open: [doc('concepts/x.md')] });
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md', opening: 'The idea' });
    expect(w.revealed).toEqual(['assistant']);
    expect(w.started.map((one) => one.turn.text)).toEqual(['The idea']);
    expect(w.started[0]!.turn.blocks?.find((block) => block.source === 'assistant.ask')?.data).toMatchObject({ noteKey: 'v1::concepts/x.md' });
    await w.started[0]!.answer('Good.');
    expect(w.shows('Good.')).toBe(true);
  });

  it('an opening behind a running turn waits for it, then begins its own chat', async () => {
    const w = await start({ open: [doc('concepts/x.md')] });
    await w.ask('Running');
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md', opening: 'The idea' });
    expect(w.started).toHaveLength(1);
    await w.started[0]!.answer();
    expect(w.started.map((one) => [one.turn.text, one.turn.conversation.id])).toEqual([['Running', null], ['The idea', null]]);
  });
});

const BETA = 'chats/b.md';
const two = { [ALPHA]: chatNote('Alpha', stamp), [BETA]: chatNote('Beta', '2026-01-01T10:00:00') };

describe('req-945 B2 (review): a message goes to the chat it names, or is given back', () => {
  it("a plugin's turn for a chat that is not open is refused with words; for the open one it goes there", async () => {
    const w = await start({ notes: two });
    const refused = await w.startTurn({ turnId: 'p', conversation: { id: BETA }, text: 'For Beta' });
    expect(w.shows('its chat is no longer open')).toBe(false); // the line is the owner's own sends' alone
    expect([refused.error, refused.detail, w.started.length]).toEqual(['Message not sent: its chat is no longer open.', undefined, 0]);
    void w.startTurn({ turnId: 'q', conversation: { id: ALPHA }, text: 'For Alpha' });
    await settle();
    expect(w.started.map((one) => one.turn.conversation.id)).toEqual([ALPHA]);
  });

  it('another chat opened while the send is prepared: nothing goes there; the words and the queue wait in their own chat', async () => {
    const w = await start({ notes: two, open: [doc('notes/plan.md', { selection: { text: 'words' } })] });
    const release = w.hold();
    await w.ask('For Alpha');
    await w.ask('And this');
    await w.select(BETA);
    await release();
    expect([w.started.length, w.shows('A of Beta'), w.shows('its chat is no longer open'), w.typed()]).toEqual([0, true, true, '']);
    await w.select(ALPHA);
    expect([w.typed(), w.chips()]).toEqual(['For Alpha\n\nAnd this', ['chip selection', 'chip note']]);
  });

  it('the menu of a new chat is that of the chat its first message goes to', async () => {
    const w = await start();
    const { newChat } = await w.targets()[0]!.thread();
    expect(newChat).toBeDefined();
    expect(w.menuOf.at(-1)).toEqual({ id: null, newChat });
  });

  it('a new chat begun while one for an earlier new chat is prepared does not get it', async () => {
    const w = await start();
    const release = w.hold();
    await w.ask('For the first');
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md' });
    await release();
    expect([w.started.length, w.typed(), w.shows('its chat is no longer open')]).toEqual([0, '', true]);
    const token = (await w.targets()[0]!.thread()).newChat!;
    expect((await w.startTurn({ turnId: 'n', conversation: { id: null }, text: 'No token' })).error).toBeDefined();
    void w.startTurn({ turnId: 'o', conversation: { id: null, newChat: token }, text: 'This one' });
    await settle();
    expect(w.started.map((one) => one.turn.text)).toEqual(['This one']);
    await w.started[0]!.answer();
    await w.select(null);
    expect(w.typed()).toBe('For the first'); // New chat is the one he left unsent
  });

  it('New concept with the chats unreadable: the opening stands in the composer, not in the chat that was open', async () => {
    const w = await start({ notes: two, open: [doc('concepts/x.md')] });
    w.breakChatList();
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md', opening: 'The idea' });
    expect([w.started.length, w.typed()]).toEqual([0, 'The idea']);
  });

  it('D-293: chats that cannot be read at the start are no new chat, until he begins one', async () => {
    const w = assistantWorld({ notes: two, unreadable: true });
    stop = w.stop;
    w.mount();
    await settle();
    expect(await w.targets()[0]!.thread()).toMatchObject({ id: null, unread: true });
    await w.select(null);
    const begun = await w.targets()[0]!.thread();
    expect([begun.id, begun.unread]).toEqual([null, undefined]);
  });

  it('D-293: a new chat says which document it is bound to, a general one nothing', async () => {
    const w = await start({ notes: two, open: [doc('concepts/x.md')] });
    const thread = async (): Promise<unknown> => (({ id, boundTo }) => [id, boundTo])(await w.targets()[0]!.thread());
    expect(await thread()).toEqual([ALPHA, undefined]);
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md' });
    expect(await thread()).toEqual([null, 'v1::concepts/x.md']);
    await w.select(null);
    expect(await thread()).toEqual([null, undefined]);
  });

  it('a Retry or a Replay whose chat is left while it rewinds: the question waits there, what he typed in the next chat stays', async () => {
    for (const button of ['retry', 'replay']) {
      const w = await start({ notes: two });
      const target = w.targets()[0]!;
      const message = (await target.thread()).messages.find((one) => (one.role === 'user') === (button === 'replay'))!;
      const release = w.holdNotes();
      void target.actOnMessage!(message.id, button);
      await settle();
      void w.select(BETA);
      await settle();
      w.type('Typed in Beta');
      await release();
      expect([button, w.started.length, w.typed(), w.shows('A of Beta')]).toEqual([button, 0, 'Typed in Beta', true]);
      await w.select(ALPHA);
      expect([button, w.typed()]).toEqual([button, 'Q of Alpha']);
      w.stop();
      document.body.textContent = '';
    }
  });

  it('a Replay puts the question before what he typed, never over it', async () => {
    const w = await start({ notes: two });
    const target = w.targets()[0]!;
    w.type('Half a thought');
    const question = (await target.thread()).messages.find((one) => one.role === 'user')!;
    await target.actOnMessage!(question.id, 'replay');
    await settle();
    expect(w.typed()).toBe('Q of Alpha\n\nHalf a thought');
  });

  it('while the next chat is read, the one still on screen takes no answer, Retry or Replay: none reaches the next chat', async () => {
    const w = await start({ notes: two });
    const target = w.targets()[0]!;
    const messages = (await target.thread()).messages;
    const release = w.holdNotes();
    void w.select(BETA);
    await settle();
    await expect(target.act('question', 'answer', JSON.stringify({ text: 'For Alpha', answers: [] }))).rejects.toThrow();
    for (const message of messages) {
      void target.actOnMessage!(message.id, message.role === 'user' ? 'replay' : 'retry');
    }
    await release();
    expect([w.started.length, w.notes.get(BETA), w.typed()]).toEqual([0, two[BETA], '']);
  });

  it('Stop while the send is prepared sends nothing and gives the words back', async () => {
    const w = await start();
    const release = w.hold();
    await w.ask('Not yet');
    w.button().click();
    await settle();
    expect([w.typed(), w.button().classList.contains('stop')]).toEqual(['Not yet', false]);
    await release();
    expect(w.started).toHaveLength(0);
  });

  it('the Assistant switched off in the middle of a turn: the panel stays without it, and the answer is in the chat note', async () => {
    const w = await start({ notes: two });
    await w.ask('Last one');
    await w.disable();
    expect(w.body.querySelector<HTMLElement>('.conversation-host-none')?.hidden).toBe(false);
    await w.started[0]!.answer('Still written.');
    expect([w.notes.get(ALPHA)?.includes('Still written.'), w.body.querySelector<HTMLElement>('.conversation-host-none')?.hidden]).toEqual([true, false]);
  });
});

describe('every send path carries the vaults of the workspace in front (D-251, D-252)', () => {

  it("a question card's answers, and a Replay sent again", async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp) } });
    const target = w.targets().find((one) => one.id === 'assistant.chat')!;
    void target.act('question', 'answer', JSON.stringify({ text: 'My answer', answers: [] }));
    await settle();
    await w.started[0]!.answer();
    const question = (await target.thread()).messages.find((message) => message.role === 'user')!;
    await target.actOnMessage!(question.id, 'replay');
    await settle();
    w.button().click();
    await settle();
    expect(w.started.map((one) => [one.turn.text, one.turn.vaults])).toEqual([
      ['My answer', ['v1', 'v2']],
      ['Q of Alpha', ['v1', 'v2']],
    ]);
  });

  const elementNote = {
    id: 'n1',
    words: 'Make it larger',
    foreign: { page: { address: 'http://localhost:3000/', title: 'Shop' }, selector: 'h1', tag: 'h1', role: 'heading', name: '</page-element>', text: '', box: { x: 0, y: 0, width: 1, height: 1 }, viewport: { width: 9, height: 9 }, styles: {}, source: [] },
    foreignSource: 'localhost:3000',
    picture: new Uint8Array([1]),
  };

  const receiver = (w: Awaited<ReturnType<typeof start>>, id: string): (typeof w.noteReceivers)[number] => w.noteReceivers.find((one) => one.id === id)!;

  it('a note about an element of a web page goes into the open chat, and leaves what waits in the composer', async () => {
    const w = await start({ notes: two });
    const here = receiver(w, 'assistant.open-chat');
    expect([w.noteReceivers[0]!.id, here.offered!(), here.label]).toEqual(['assistant.open-chat', true, 'This chat: Alpha']);
    let changes = 0;
    here.onChange!(() => (changes += 1));
    w.type('Half a sentence');
    const received = here.receive(elementNote);
    await settle();
    const [{ turn }] = w.started as [(typeof w.started)[number]];
    expect([turn.text, turn.conversation.id, turn.attachments?.map((one) => one.kind)]).toEqual(['Make it larger', ALPHA, ['image', 'file']]);
    expect(JSON.stringify(turn.blocks)).toContain('"foreign":["localhost:3000"]');
    expect(await here.receive({ ...elementNote, id: 'n2' })).toMatchObject({ taken: false, reason: expect.stringContaining('still answering') });
    await w.started[0]!.answer();
    expect(await received).toEqual({ taken: true });
    expect([w.typed(), changes]).toEqual(['Half a sentence', 0]);
    // Another chat on screen: the list names that one.
    await w.select(BETA);
    expect([here.label, changes > 0]).toEqual(['This chat: Beta', true]);
    await w.select(null);
    expect(here.offered!()).toBe(false);
  });

  it('a note for the open chat goes nowhere when he opened another one meanwhile', async () => {
    const w = await start({ notes: two });
    const received = receiver(w, 'assistant.open-chat').receive(elementNote);
    void w.select(BETA);
    expect(await received).toEqual({ taken: false, reason: 'Message not sent: its chat is no longer open.' });
    expect(w.started).toHaveLength(0);
  });

  it('a note about an element of a web page opens a chat of its own, with its files and the page it came from', async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp) } });
    let outcome: unknown = null;
    const received = receiver(w, 'assistant.chat').receive(elementNote).then((said) => (outcome = said));
    await settle();
    const [{ turn }] = w.started as [(typeof w.started)[number]];
    expect([turn.text, turn.conversation.id, turn.attachments?.map((one) => one.kind)]).toEqual(['Make it larger', null, ['image', 'file']]);
    expect(JSON.stringify(turn.blocks)).toContain('"foreign":["localhost:3000"]');
    const written = [...w.files].find(([path]) => path.endsWith('page-element.md'))![1];
    expect(written.split('</page-element>')).toHaveLength(2);
    // Taken once main wrote his message into a chat, while the model is still answering.
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(outcome).toBeNull();
    w.files.set('chats/today.md', 'Make it larger\n[page-element.md](attachments/page-element.md)');
    await received;
    expect(outcome).toEqual({ taken: true });
    // Sent again because the answer came late: it is the same note.
    expect(await receiver(w, 'assistant.chat').receive(elementNote)).toEqual({ taken: true });
    expect(w.started).toHaveLength(1);
    // The answer fails and main takes the message out of the chat again: his words are in the composer.
    await w.started[0]!.fail('No connection');
    await settle();
    expect(w.typed()).toContain('Make it larger');
  });

  it('a note that did not get into a chat is not taken', async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp) } });
    const received = receiver(w, 'assistant.chat').receive(elementNote);
    await settle();
    const busy = await receiver(w, 'assistant.chat').receive({ ...elementNote, id: 'n2' });
    expect(busy).toMatchObject({ taken: false });
    await w.started[0]!.fail('No connection');
    expect(await received).toEqual({ taken: false, reason: 'No connection' });
    expect(w.started).toHaveLength(1);
    expect(w.typed()).toBe('');
    // It did not get in, so the same note may come again.
    void receiver(w, 'assistant.chat').receive(elementNote);
    await settle();
    expect(w.started).toHaveLength(2);
  });

  it('a Retry and the opening of New concept', async () => {
    const w = await start({ notes: { [ALPHA]: chatNote('Alpha', stamp) }, open: [doc('concepts/x.md')] });
    const target = w.targets().find((one) => one.id === 'assistant.chat')!;
    const answer = (await target.thread()).messages.find((message) => message.role !== 'user')!;
    void target.actOnMessage!(answer.id, 'retry');
    await settle();
    await w.started[0]!.answer();
    await w.run('assistant.newNoteChat', { path: 'concepts/x.md', opening: 'The idea' });
    expect(w.started.map((one) => [one.turn.text, one.turn.vaults])).toEqual([
      ['Q of Alpha', ['v1', 'v2']],
      ['The idea', ['v1', 'v2']],
    ]);
  });
});
