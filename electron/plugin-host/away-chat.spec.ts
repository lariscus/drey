import { describe, expect, it, vi } from 'vitest';
import type { OwnerChatSent } from '../../shared/plugin-api';
import { awayWorld, recorded, SECRET, things, tool, type AwayAsked } from './away-chat.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

const chatOf = (sent: OwnerChatSent): string => {
  if (sent.kind !== 'answered') {
    throw new Error(`not answered: ${JSON.stringify(sent)}`);
  }
  return sent.chat;
};
const message = (key: string, text: string, chat: string | null = null) => ({ key, chat, text });

/** A promise somebody else ends. */
function gate() {
  let open = (): void => undefined;
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { passed, open };
}

describe("the owner's chats on a page of a plugin (ADR-0215)", () => {
  it('are the same ones: the page and a window write into one chat, one after the other', async () => {
    const w = awayWorld();
    const { page, desk } = w.start();
    const chat = chatOf(await page.send(message('k1', 'From the phone')));
    const [first, second] = [gate(), gate()];
    w.script.run = async ({ all }) => (all.includes('again from the phone') ? 'Phone answer.' : (first.open(), await second.passed, 'Desk answer.'));
    const atDesk = desk('at the desk', chat);
    await first.passed;
    const away = page.send(message('k2', 'again from the phone', chat));
    expect((await page.list())[0]).toMatchObject({ id: chat, running: true, unread: false });
    second.open();
    await Promise.all([atDesk, away]);
    expect(w.turns(chat).map(({ text }) => text)).toEqual(['From the phone', 'Answer.', 'at the desk', 'Desk answer.', 'again from the phone', 'Phone answer.']);
    expect((await page.read(chat))!.turns.map(({ by }) => by)).toEqual(['owner', 'assistant', 'owner', 'assistant', 'owner', 'assistant']);
  });

  it('tell the page what happens in them, a turn of a window too', async () => {
    const w = awayWorld();
    const { page, desk, events } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    expect(events.filter(({ kind }) => kind !== 'chats')).toEqual([{ kind: 'began', chat, key: 'k1' }, { kind: 'words', chat, text: 'Answer.' }, { kind: 'ended', chat }]);
    expect(w.seen.windows).toEqual([chat, chat]);
    events.length = 0;
    await desk('q2', chat);
    expect(events.filter(({ kind }) => kind !== 'chats')).toEqual([{ kind: 'began', chat }, { kind: 'ended', chat }]);
  });

  it('take what he writes there as his own words, and what he picked as his answers', async () => {
    const w = awayWorld();
    const { page } = w.start();
    w.script.run = async ({ call }) => (await call('question', { question: 'Which size?', options: ['Small', 'Large'] }), 'One question.');
    const chat = chatOf(await page.send(message('k1', 'Bake a cake')));
    expect(w.turns(chat)[0]!.meta.typed).toBe(true);
    expect((await page.read(chat))!.turns.at(-1)!.questions).toEqual([{ text: 'Which size?', options: ['Small', 'Large'] }]);
    let heard = '';
    w.script.run = async ({ all }) => ((heard = all), 'Good.');
    await page.send({ ...message('k2', 'Thanks', chat), answers: [{ question: 'Which size?', picked: [1, 7] }, { question: 'Not asked', picked: [0] }] });
    expect(w.turns(chat)[2]).toMatchObject({ text: '> Which size?\nLarge\n\nThanks', meta: { answers: [{ q: 'Which size?', ticks: [1] }], typed: '' } });
    expect(heard).toContain('Answered: Which size?');
    expect((await page.read(chat))!.turns.some(({ questions }) => questions !== undefined)).toBe(false);
  });

  it('belong to a thing of the plugin that serves the page, never to that of another one', async () => {
    const w = awayWorld(things({ read: async (id) => ({ title: `Cake ${id}`, state: 'baking' }) }));
    const { page } = w.start();
    const own = chatOf(await page.send({ ...message('k1', 'q'), about: { ability: 'demo', id: '7' } }));
    const other = chatOf(await page.send({ ...message('k2', 'other'), about: { ability: 'mail', id: '7' }, things: [{ ability: 'mail', id: '7' }] }));
    const about = new Map((await page.list()).map((chat) => [chat.id, chat.about]));
    expect([about.get(own), about.get(other)]).toEqual([{ ability: 'demo', id: '7' }, undefined]);
  });

  it('are held by the Assistant alone, and a page names nothing but a chat', async () => {
    const w = awayWorld();
    const { page, release } = w.start();
    page.hold(page);
    expect(w.seen.log.join()).toContain('"demo" may not keep');
    const chat = chatOf(await page.send(message('k1', 'q')));
    w.files.set('notes/secret.md', `# User\n${SECRET}`);
    expect([await page.read('notes/secret.md'), await page.read('chats/../notes/secret.md')]).toEqual([null, null]);
    expect(await page.send(message('k2', 'q', 'notes/secret.md'))).toMatchObject({ kind: 'refused', why: 'failed' });
    release();
    expect([await page.state(), await page.list(), await page.read(chat)]).toEqual([{ kind: 'off' }, [], null]);
    expect(await page.send(message('k3', 'q'))).toEqual({ kind: 'refused', why: 'off', text: 'The Assistant is off in Drey' });
  });

  it('say that language models are off, and take the same message once they are on', async () => {
    const w = awayWorld();
    const { page } = w.start();
    w.config.llm.enabled = false;
    expect(await page.state()).toEqual({ kind: 'models-off' });
    expect(await page.send(message('k1', 'q'))).toMatchObject({ kind: 'refused', why: 'models-off' });
    w.config.llm.enabled = true;
    expect(await page.state()).toEqual({ kind: 'on', model: 'Sonnet' });
    expect((await page.send(message('k1', 'q'))).kind).toBe('answered');
  });
});

describe('a message that is sent again', () => {
  it('joins the turn that runs, and answers the same after it, without a second turn', async () => {
    const w = awayWorld();
    const { page } = w.start();
    const [first, second] = [page.send(message('k1', 'q')), page.send(message('k1', 'q'))];
    const sent = await first;
    expect([await second, await page.send(message('k1', 'q'))]).toEqual([sent, sent]);
    expect([w.seen.calls, w.files.size]).toEqual([1, 1]);
  });

  it('never runs again after Drey ended in it: the page hears where it stands, or that nobody knows', async () => {
    const w = awayWorld();
    const { page } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    const reached = gate();
    w.script.run = async () => (reached.open(), new Promise(() => undefined));
    void page.send(message('k2', 'cut', chat));
    await reached.passed;
    w.kept.set('sent', [...(w.kept.get('sent') as unknown[]), ['k3', null, null, null]]);
    const again = w.start().page;
    w.script.run = async () => 'Must not run.';
    expect(await again.send(message('k1', 'q'))).toEqual({ kind: 'answered', chat });
    expect(await again.send(message('k2', 'cut', chat))).toEqual({ kind: 'cut', chat });
    expect(await again.send(message('k3', 'q'))).toEqual({ kind: 'cut', chat: null });
    expect(w.seen.calls).toBe(2);
  });

  it('is taken anew where the first try left nothing in a chat, and an error of a model is not quoted on the page', async () => {
    const w = awayWorld();
    const { page } = w.start();
    w.script.run = async () => Promise.reject(new Error('E:/home/private.md is broken'));
    expect(await page.send(message('k1', 'q'))).toEqual({ kind: 'refused', why: 'failed', text: 'assistant.away.failed' });
    expect([w.files.size, w.seen.log.join()]).toEqual([0, expect.stringContaining('private.md is broken')]);
    w.script.run = async () => 'Now.';
    expect((await page.send(message('k1', 'q'))).kind).toBe('answered');
  });

  it('may be stopped from the page, and a chat that read something private refuses with its sentence', async () => {
    const w = awayWorld();
    const { page } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    const reached = gate();
    w.script.run = async ({ signal }) => (reached.open(), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error))));
    const sent = page.send(message('k2', 'long', chat));
    await reached.passed;
    expect([await page.stop(chat), await page.stop('chats/none.md')]).toEqual([true, false]);
    expect([await sent, w.turns(chat).length]).toEqual([{ kind: 'refused', why: 'stopped', text: '' }, 2]);
    w.files.set(chat, w.files.get(chat)!.replace('---\n', '---\nreadPrivate: true\n'));
    w.config.llm.mayReadPrivate = false;
    expect(await page.send(message('k3', 'more', chat))).toEqual({ kind: 'refused', why: 'failed', text: 'assistant.ask.bound' });
    expect((await page.read(chat))!.turns).toHaveLength(2);
  });
});

describe('what a message from a page reaches', () => {
  it('is neither a note nor code, no server, no tab and no question in a window; the web search works', async () => {
    const w = awayWorld({ tools: [tool('demo_look')] });
    const { page } = w.start();
    let asked!: AwayAsked;
    const answers: string[] = [];
    w.script.run = async (one) => {
      asked = one;
      for (const name of ['web_search', 'web_fetch', 'vault_read', 'repo_read', 'tasks_list']) {
        answers.push(await one.call(name));
      }
      return 'Done.';
    };
    const chat = chatOf(await page.send(message('k1', 'q')));
    expect(asked.offered).toEqual(expect.arrayContaining(['web_search', 'web_fetch', 'demo_look', 'question']));
    expect(asked.offered.filter((name) => /^(vault_|repo_|git_|group_|mcp__|tasks_|template_|web_tab)|file_report|build|skill_draft|needs_web/.test(name))).toEqual([]);
    expect(answers[0]).toContain('found');
    expect(answers[1]).toMatch(/^Error: the owner has to agree .*phone/);
    expect([answers.slice(2).every((answer) => answer.startsWith('Error: there is no tool')), w.ran]).toEqual([true, ['web_search']]);
    expect(String(asked.messages[0]!.content)).toContain('does not work from the phone');
    expect(w.files.get(chat)).not.toContain(SECRET);
  });

  it('is not what Drey read at the desk before, though its words stay; what a plugin answered goes along', async () => {
    const w = awayWorld({ tools: [tool('demo_look', { run: async () => ({ text: 'Ticket text.', files: [] }) }), tool('demo_note', { run: async () => ({ text: 'Changes of the ticket.', files: [{ vaultId: 'v1', path: 'a.md' }] }) })] });
    const { page, desk } = w.start();
    w.script.run = async ({ call }) => {
      expect(await call('vault_read', { path: 'a.md' })).toContain(SECRET);
      await call('demo_note');
      await call('demo_look');
      await call('mcp__mail__send');
      return 'I read it.';
    };
    const { chatPath } = await desk('Read a.md', null, { extraFiles: [{ path: 'b.md', body: SECRET, vaultId: 'v1' }], selection: SECRET, selectionIn: { path: 'a.md', vaultId: 'v1' } });
    let all = '';
    w.script.run = async (one) => ((all = one.all), 'Yes.');
    await page.send(message('k1', 'And?', chatPath));
    expect(all).toContain('I read it.');
    expect(all).toContain('Ticket text.');
    expect(all).toContain('Changes of the ticket.');
    expect(all).not.toContain(SECRET);
    await desk('And now?', chatPath);
    expect(all).toContain(SECRET);
  });

  it('is said to the plugin, so its own text of notes and code can stay away', async () => {
    const look = recorded('demo_look');
    const states: unknown[] = [];
    const w = awayWorld({ tools: [look.tool], state: async ({ away }) => (states.push(away), { text: 'Two wait.', files: [] }) });
    const { page, desk } = w.start();
    w.script.run = async ({ call }) => (await call('demo_look'), 'Done.');
    await page.send(message('k1', 'q'));
    await desk('q', null);
    expect([look.got.map(({ call }) => call.away), states]).toEqual([[true, undefined], [true, undefined]]);
  });
});

describe('a card on a page', () => {
  const ACTS = { does: 'changes' as const, card: async () => ({ title: 'Bake it', button: 'Bake' }) };

  it('is pressed there where its plugin allows it, once, with what the card showed', async () => {
    const bake = recorded('demo_bake', { ...ACTS, away: true });
    const w = awayWorld({ tools: [bake.tool] });
    const { page } = w.start();
    w.script.run = async ({ call }) => (expect(await call('demo_bake', { what: 'cake' })).not.toContain('phone'), 'It waits.');
    const chat = chatOf(await page.send(message('k1', 'Bake')));
    const card = (await page.read(chat))!.turns.at(-1)!.cards[0]!;
    expect(card).toMatchObject({ title: 'Bake it', button: 'Bake', state: 'open', press: true });
    expect(JSON.stringify(card)).not.toContain('cake');
    expect(await page.click({ chat, card: card.id, seen: 'older', does: 'press' })).toEqual({ kind: 'changed' });
    expect(await Promise.all([page.click({ chat, card: card.id, seen: card.seen, does: 'press' }), page.click({ chat, card: card.id, seen: card.seen, does: 'press' })])).toEqual(expect.arrayContaining([{ kind: 'settled' }, { kind: 'gone' }]));
    expect(bake.got.map(({ call }) => [call.from, call.away])).toEqual([['click', true]]);
    expect((await page.read(chat))!.turns.at(-1)!.cards[0]).toMatchObject({ state: 'done', press: false });
  });

  it('is only put away there where its plugin does not, also by a page that presses it all the same', async () => {
    const bake = recorded('demo_bake', { ...ACTS, away: ({ what }) => what !== 'house' });
    const w = awayWorld({ tools: [bake.tool] });
    const { page } = w.start();
    w.script.run = async ({ call }) => (expect(await call('demo_bake', { what: 'house' })).toContain('in Drey on his computer'), 'It waits.');
    const chat = chatOf(await page.send(message('k1', 'Bake')));
    const card = (await page.read(chat))!.turns.at(-1)!.cards[0]!;
    expect(card.press).toBe(false);
    expect(await page.click({ chat, card: card.id, seen: card.seen, does: 'press' })).toEqual({ kind: 'desk' });
    expect((await page.read(chat))!.turns.at(-1)!.cards[0]!.state).toBe('open');
    expect(await page.click({ chat, card: card.id, seen: card.seen, does: 'discard' })).toEqual({ kind: 'settled' });
    expect([bake.got, (await page.read(chat))!.turns.at(-1)!.cards[0]!.state]).toEqual([[], 'declined']);
  });
});
