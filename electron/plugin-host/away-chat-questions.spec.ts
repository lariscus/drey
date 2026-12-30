import { describe, expect, it, vi } from 'vitest';
import type { OwnerChatSent } from '../../shared/plugin-api';
import { awayWorld } from './away-chat.spec-support';

vi.mock('electron', () => ({ app: { isPackaged: false, getPath: () => '' } }));

const SIZE = {
  question: 'Which size shall the cake have?',
  about: 'The cake for Saturday goes into one of your two tins, and the amount of flour in the recipe follows from it.',
  if_nothing: 'I write the recipe for the large tin.',
  options: [
    { label: 'Small', reason: 'Four guests eat it up.' },
    { label: 'Large', reason: 'There is some left for Sunday.' },
  ],
  recommended: 1,
};
const ICING = { ...SIZE, question: 'Which icing shall it get?', options: [{ label: 'Lemon', reason: 'You have lemons.' }, { label: 'None', reason: 'It is sweet enough.' }] };

/** A chat in which Pia asks both questions. */
async function asked() {
  const w = awayWorld();
  const started = w.start();
  w.script.run = async ({ call }) => (await call('question', SIZE), await call('question', ICING), 'Two questions.');
  const sent: OwnerChatSent = await started.page.send({ key: 'k1', chat: null, text: 'Bake a cake' });
  const chat = sent.kind === 'answered' ? sent.chat : '';
  w.script.run = async () => 'Good.';
  const [first] = await started.page.waiting();
  const pick = (key: string, more: object = {}) => ({ key, chat, at: first!.at, answers: [{ question: SIZE.question, picked: [0], own: 'Four of us.' }], ...more });
  return { w, ...started, chat, pick };
}

describe('the questions that wait in the chats (ADR-0223)', () => {
  it('are there with all that the card says, until he writes in the chat, on a page or in a window, or the chat is gone', async () => {
    const { w, page, desk, chat } = await asked();
    expect(await page.waiting()).toMatchObject([
      { chat, title: 'Bake a cake', ask: { title: SIZE.question, question: SIZE.question, about: SIZE.about, ifNothing: SIZE.if_nothing, options: SIZE.options, recommended: 1 } },
      { chat, ask: { question: ICING.question } },
    ]);
    const note = w.files.get(chat)!;
    // What Pia says by herself since closes no card.
    w.files.set(chat, `${note}\n## Assistant\n<!-- drey: {"news":[{"ability":"demo","id":"1","why":"waits"}]} -->\n\nThe plan is ready.\n`);
    expect(await page.waiting()).toHaveLength(2);
    w.files.set(chat, note);
    await desk('Forget the cake.', chat);
    expect(await page.waiting()).toEqual([]);
    w.files.set(chat, note);
    expect(await page.waiting()).toHaveLength(2);
    w.files.delete(chat);
    expect(await page.waiting()).toEqual([]);
  });

  it('leave a question of an older chat, which has no form, in its chat', async () => {
    const { w, page, chat } = await asked();
    w.files.set(chat, w.files.get(chat)!.replace(/"form":\{[^}]*\}/, '"was":{}'));
    expect((await page.waiting()).map(({ ask }) => ask.question)).toEqual([ICING.question]);
  });

  it('are answered in one message in the chat, once: again, after a new start too, and by a second answer nothing more is said', async () => {
    const { w, page, chat, pick } = await asked();
    expect(await Promise.all([page.answer(pick('a1')), page.answer(pick('a1')), page.answer(pick('a2'))])).toEqual([{ kind: 'answered', chat }, { kind: 'answered', chat }, { kind: 'over' }]);
    const again = w.start().page;
    expect(await again.answer(pick('a1'))).toEqual({ kind: 'answered', chat });
    expect(await again.answer(pick('a3'))).toEqual({ kind: 'over' });
    const turns = w.turns(chat);
    expect(turns).toHaveLength(4);
    expect(turns[2]).toMatchObject({ text: '> Which size shall the cake have?\nSmall\nFour of us.', meta: { answers: [{ q: SIZE.question, ticks: [0], own: 'Four of us.' }] } });
    expect(await again.waiting()).toEqual([]);
  });

  it('may go once more when the answer failed, and wait again until then', async () => {
    const { w, page, chat, pick } = await asked();
    w.script.run = async () => Promise.reject(new Error('no model'));
    expect(await page.answer(pick('a1'))).toMatchObject({ kind: 'refused', why: 'failed' });
    expect(await page.waiting()).toHaveLength(2);
    w.script.run = async () => 'Good.';
    expect(await page.answer(pick('a1'))).toEqual({ kind: 'answered', chat });
  });

  it("answered in a window, are a turn of the window with Drey's tools; answered on a page, one without them", async () => {
    for (const desk of [true, false]) {
      const { w, page, chat, pick } = await asked();
      let offered: readonly string[] = [];
      w.script.run = async (call) => ((offered = call.offered), 'Good.');
      expect(await page.answer(pick('a1', desk ? { desk } : {}))).toEqual({ kind: 'answered', chat });
      expect(offered.includes('vault_read')).toBe(desk);
    }
  });

  it('take no answer while his next message is on its way', async () => {
    const { w, page, desk, chat, pick } = await asked();
    let done = (): void => undefined;
    w.script.run = () => new Promise((resolve) => (done = () => resolve('Good.')));
    const next = desk('Forget the cake.', chat);
    expect(await page.answer(pick('a1'))).toEqual({ kind: 'over' });
    await vi.waitFor(() => (done(), expect(w.turns(chat)).toHaveLength(4)));
    await next;
  });
});
