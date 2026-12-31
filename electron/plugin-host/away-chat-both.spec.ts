import { describe, expect, it, vi } from 'vitest';
import { PDF_NAMED } from '../../shared/pdf-text';
import type { OwnerChatSent } from '../../shared/plugin-api';
import { awayWorld, recorded } from './away-chat.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

const message = (key: string, text: string, chat: string | null = null) => ({ key, chat, text });
const chatOf = (sent: OwnerChatSent): string => (sent as { chat: string }).chat;

function gate() {
  let open = (): void => undefined;
  const passed = new Promise<void>((resolve) => (open = resolve));
  return { passed, open };
}

/** A model that writes until it is stopped. */
function endless(w: ReturnType<typeof awayWorld>) {
  const reached = gate();
  w.script.run = async ({ signal }) => (reached.open(), new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason as Error))));
  return reached.passed;
}

describe('a message without an answer', () => {
  it('is not asked a second time where it still stands in its chat, because the note changed meanwhile', async () => {
    const w = awayWorld();
    const { page } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    w.script.run = async () => {
      w.files.set(chat, `${w.files.get(chat)!}\n## Assistant\n<!-- drey: {"news":[{"ability":"demo","id":"1","why":"waits"}]} -->\n\nThe plan is ready.\n`);
      throw new Error('no connection');
    };
    expect(await page.send(message('k2', 'Only once', chat))).toEqual({ kind: 'cut', chat });
    w.script.run = async () => 'Must not run.';
    expect(await page.send(message('k2', 'Only once', chat))).toEqual({ kind: 'cut', chat });
    expect(w.turns(chat).filter(({ text }) => text === 'Only once')).toHaveLength(1);
    expect(await w.start().page.send(message('k2', 'Only once', chat))).toEqual({ kind: 'cut', chat });
    expect(w.seen.calls).toBe(2);
  });

  it('is found where it stands also after something before it went', async () => {
    const w = awayWorld();
    const { page } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    await page.send(message('k2', 'Second', chat));
    const note = w.files.get(chat)!;
    const [head, , , ...rest] = note.split(/(?=^## (?:User|Assistant)$)/m);
    w.files.set(chat, [head, ...rest].join(''));
    expect(await w.start().page.send(message('k2', 'Second', chat))).toEqual({ kind: 'answered', chat });
    expect(w.seen.calls).toBe(2);
  });
});

describe('Stop', () => {
  it('on the page ends a turn a window began', async () => {
    const w = awayWorld();
    const { page, desk } = w.start();
    const chat = chatOf(await page.send(message('k1', 'q')));
    const reached = endless(w);
    const atDesk = desk('long', chat).then(() => 'answered', () => 'stopped');
    await reached;
    expect(w.seen.runs).toEqual([]);
    expect([await page.stop(chat), await atDesk, await page.stop(chat)]).toEqual([true, 'stopped', false]);
    expect(w.turns(chat)).toHaveLength(2);
  });

  it('in a window ends a turn of the page: the window hears that it runs, and that it is over', async () => {
    const w = awayWorld();
    const { page, stop } = w.start();
    const reached = endless(w);
    const sent = page.send(message('k1', 'long'));
    await reached;
    const [run] = w.seen.runs;
    expect([w.seen.runs.length, run!.since > 0, w.files.has(run!.chat)]).toEqual([1, true, true]);
    expect(await stop(run!.chat)).toBe(true);
    expect([await sent, w.seen.runs]).toEqual([{ kind: 'refused', why: 'stopped', text: '' }, []]);
  });
});

describe('a card that says something else by now', () => {
  it('is not put away by a page that shows the older one', async () => {
    const bake = recorded('demo_bake', { does: 'changes', card: async () => ({ title: 'Bake it', button: 'Bake' }) });
    const w = awayWorld({ tools: [bake.tool] });
    const { page } = w.start();
    w.script.run = async ({ call }) => (await call('demo_bake', { what: 'cake' }), 'It waits.');
    const chat = chatOf(await page.send(message('k1', 'Bake')));
    const card = (await page.read(chat))!.turns.at(-1)!.cards[0]!;
    expect(await page.click({ chat, card: card.id, seen: 'older', does: 'discard' })).toEqual({ kind: 'changed' });
    expect((await page.read(chat))!.turns.at(-1)!.cards[0]!.state).toBe('open');
  });
});

describe('a picture from the page', () => {
  const PNG = Buffer.from('a picture').toString('base64');
  const picture = { name: 'cake.png', mime: 'image/png', data: PNG };

  it('is an attachment of the chat, kept beside it as at the desk, and Pia sees it', async () => {
    const w = awayWorld();
    const { page } = w.start();
    let got: unknown;
    w.script.run = async ({ pictures }) => ((got = pictures), 'A cake.');
    const chat = chatOf(await page.send({ ...message('k1', 'What is this?'), pictures: [picture] }));
    expect([[...w.pictures.files.keys()], [...w.pictures.vaults]]).toEqual([['chats/attachments/1.png'], ['v1']]);
    expect(w.turns(chat)[0]!.attachments).toEqual([expect.objectContaining({ kind: 'image', path: 'chats/attachments/1.png' })]);
    expect(JSON.stringify(got)).toContain(PNG);
    expect((await page.read(chat))!.turns.map(({ pictures }) => pictures)).toEqual([1, undefined]);
    let all = '';
    w.script.run = async (one) => ((all = one.all), 'Yes.');
    await page.send(message('k2', 'And?', chat));
    expect(all).toContain('[image attached: chats/attachments/1.png]');
  });

  it('is said to be left out, by its name, where the model sees none or it is no picture', async () => {
    const w = awayWorld();
    const { page } = w.start();
    w.pictures.see = false;
    expect(await page.send({ ...message('k1', 'q'), pictures: [picture, { name: 'x.svg', mime: 'image/svg+xml', data: PNG }] })).toEqual({
      kind: 'answered',
      chat: expect.any(String) as string,
      left: 'conversation.attachment.refused.malformed x.svg conversation.attachment.refused.blind cake.png',
    });
  });

  it('may be a PDF: she can read that file in this chat, and nothing else of his notes', async () => {
    const w = awayWorld();
    const { page, desk } = w.start();
    const asked: { offered: readonly string[]; all: string }[] = [];
    w.script.run = async (one) => (asked.push(one), 'Read.');
    const chat = chatOf(await page.send({ ...message('k1', 'What is due?'), pictures: [{ name: 'Bill May.pdf', mime: 'application/pdf', data: PNG }, picture] }));
    await page.send(message('k2', 'And until when?', chat));
    expect(w.turns(chat)[0]!.attachments.map(({ kind, path }) => `${kind} ${path}`)).toEqual(['note chats/attachments/Bill May.pdf', 'image chats/attachments/1.png']);
    expect(asked.map(({ offered }) => offered.filter((name) => /^(vault|repo|group|tasks)/.test(name)))).toEqual([['vault_read'], ['vault_read']]);
    expect(asked.map(({ all }) => all.includes('chats/attachments/Bill May.pdf): [named only: PDF'))).toEqual([true, true]);
    expect((await page.read(chat))!.turns.map(({ files }) => files?.map(({ name }) => name))).toEqual([['Bill May.pdf'], undefined, undefined, undefined]);
    // One he attached at the desk stays there.
    const other = (await desk('Read it', null, { extraFiles: [{ path: 'chats/attachments/Bill May.pdf', body: PDF_NAMED, vaultId: 'v1' }] })).chatPath;
    await page.send(message('k3', 'And?', other));
    expect(asked.at(-1)!.offered).not.toContain('vault_read');
  });

  it('leaves no file where nothing of its message stayed', async () => {
    const w = awayWorld();
    const { page } = w.start();
    w.script.run = async () => Promise.reject(new Error('no connection'));
    expect((await page.send({ ...message('k1', 'q'), pictures: [picture] })).kind).toBe('refused');
    expect(w.pictures.files.size).toBe(0);
  });
});
