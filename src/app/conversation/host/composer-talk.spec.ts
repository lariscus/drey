// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest';
import type { ConversationCard, ConversationMessage, DictationListener, TalkListener } from '../../../../shared/plugin-api/renderer';
import { controller, mount as mountOver, pia, settle, sided, withResizeObserver } from './composer-fixtures';
import { ComposerTalk } from './composer-talk';
import { screenState } from './screen-state';

/** A conversation by voice over the field (SDK 1.254). */
withResizeObserver({ beforeAll, afterAll });
let destroy: () => void = () => undefined;
afterEach(() => {
  destroy();
  document.body.textContent = '';
});

async function talks(draft = '', access: 'allowed' | 'forbidden' = 'allowed', target = pia) {
  const runs: { on: DictationListener; finish: Mock<() => void> }[] = [];
  const source = { ready: () => true, onChange: () => () => undefined, start: (on: DictationListener) => (runs.push({ on, finish: vi.fn<() => void>() }), runs.at(-1)!) };
  const talk = new ComposerTalk({ thread: () => null, busy: () => false });
  const made = mountOver(target, { draft, talk, dictation: { dictation: () => source, microphone: () => Promise.resolve(access) } });
  destroy = () => made.composer.destroy();
  const told: string[] = [];
  const say = (word: string) => () => void told.push(word);
  const on: TalkListener = { pressed: say('pressed'), typing: say('typing'), sending: say('sending'), sent: say('sent'), over: say('over') };
  const one = talk.begin(on);
  one.listen(true);
  await settle();
  runs.at(-1)?.on.state('listening');
  const key = (name: string): boolean => made.panel.querySelector('.cm-content')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const end = (): void => runs.at(-1)!.on.ended({ kind: 'finished' });
  return { ...made, talk, one, told, runs, key, end, mic: made.panel.querySelector<HTMLButtonElement>('.mic')!, text: () => made.editor.state.doc.toString(), empty: () => made.panel.querySelector('.composer-placeholder')!.textContent, ring: () => made.panel.querySelector('.send-ring path')?.getAttribute('stroke-dasharray') ?? null };
}

describe('sending', () => {
  it('waits for the last word', async () => {
    const { one, runs, sends, told, end } = await talks();
    runs[0]!.on.words('Write the');
    one.send();
    expect([sends, runs[0]!.finish.mock.calls.length]).toEqual([[], 1]);
    runs[0]!.on.words('Write the page.');
    end();
    expect([sends.map(({ text }) => text), told]).toEqual([['Write the page.'], ['sending', 'sent']]);
  });

  it.each<[string, (parts: Awaited<ReturnType<typeof talks>>) => unknown]>([
    ['he types', ({ type }) => type('Write a page')],
    ['he clicks into the text', ({ panel }) => panel.querySelector('.composer-input')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['a card opens', ({ one }) => one.listen(false)],
    ['he ends it', ({ key }) => key('Escape')],
    ['another chat is on screen', ({ show }) => show({ chat: 'c2' })],
  ])('does not happen any more when %s before the last word', async (_name, act) => {
    const parts = await talks();
    parts.runs[0]!.on.words('Write the');
    parts.one.send();
    act(parts);
    parts.end();
    expect(parts.sends).toEqual([]);
  });
});

describe('what he does', () => {
  it('typing ends the microphone and is told, words that the recognition writes are not', async () => {
    const { runs, type, told } = await talks();
    runs[0]!.on.words('Write');
    expect(told).toEqual([]);
    type('Write it');
    expect([told, runs[0]!.finish.mock.calls.length]).toEqual([['typing'], 1]);
  });

  it('a selection by keyboard is the beginning of a correction, the caret the recognition moves is not', async () => {
    const { editor, runs, told } = await talks();
    runs[0]!.on.words('Write the page');
    expect(told).toEqual([]);
    editor.dispatch({ selection: { anchor: 0, head: 5 }, userEvent: 'select' });
    expect([told, runs[0]!.finish.mock.calls.length]).toEqual([['typing'], 1]);
  });

  it('a menu of the field is told while it is open, and so is what a row of it opened', async () => {
    let chosen = (): void => undefined;
    const target = { ...pia, composer: { ...sided().side, attachSections: () => [{ id: 's', label: 'S', entries: [{ id: 'e', icon: 'image', label: 'File', run: () => new Promise<void>((resolve) => (chosen = resolve)) }] }] } } as typeof pia;
    const { panel, talk } = await talks('', 'allowed', target);
    const states = [talk.state()];
    panel.querySelector<HTMLButtonElement>('.plus')!.click();
    states.push(talk.state());
    document.querySelector<HTMLElement>('[role="menuitem"]')!.click();
    states.push(talk.state());
    chosen();
    await settle();
    expect([...states, talk.state()]).toEqual(['idle', 'choosing', 'choosing', 'idle']);
  });

  it('begins nothing without a press', async () => {
    const { talk } = await talks();
    const over = vi.fn<() => void>();
    vi.stubGlobal('navigator', { userActivation: { isActive: false } });
    talk.begin({ pressed: vi.fn(), typing: vi.fn(), sending: vi.fn(), sent: vi.fn(), over });
    vi.unstubAllGlobals();
    await settle();
    expect([talk.active, over.mock.calls.length]).toEqual([false, 1]);
  });

  it('a press on the microphone ends the conversation while it is on, and only tells while it is off', async () => {
    const { mic, runs, told, end } = await talks();
    mic.click();
    expect([told, runs[0]!.finish.mock.calls.length]).toEqual([['over'], 1]);
    end();
    destroy();
    const other = await talks();
    other.one.listen(false);
    other.end();
    other.mic.click();
    expect([other.told, other.runs]).toEqual([['pressed'], [expect.anything()]]);
  });

  it('Escape ends it first, and only then stops the answer', async () => {
    const { key, stops, running, told, end, composer } = await talks();
    end();
    running(true);
    composer.render();
    key('Escape');
    expect([told, stops]).toEqual([['over'], []]);
    key('Escape');
    expect(stops).toHaveLength(1);
  });

  it('a microphone that does not open ends it, with the reason', async () => {
    const { talk, told } = await talks('', 'forbidden');
    expect([told, talk.refused(), talk.active]).toEqual([['over'], expect.stringContaining('Windows does not let Drey'), false]);
  });
});

it('shows the words of the conversation in the empty field and the ring around Send, and takes both back', async () => {
  const { one, end, empty, ring, button } = await talks();
  one.listen(false);
  end();
  one.show({ words: 'Press the microphone to go on', ring: 0.5 });
  expect([empty(), ring(), button().querySelectorAll('svg').length]).toEqual(['Press the microphone to go on', '50 200', 2]);
  one.end();
  expect([empty(), ring()]).toEqual(['Message Pia…', null]);
});

describe('the chat', () => {
  const message = (role: 'user' | 'agent', cards: readonly Partial<ConversationCard>[] = []): ConversationMessage => ({ id: role, role, text: '', cards: cards.map((card) => ({ id: 'c', kind: 'card', text: '', ...card })) });
  const state = (messages: readonly ConversationMessage[], dialog = false): string => screenState({ thread: () => ({ id: 's', title: '', messages }), busy: () => false }, { dialog, menu: false });

  it.each<[string, Partial<ConversationCard>, string]>([
    ['with buttons', { actions: [{ id: 'ok', label: 'OK' }] }, 'question'],
    ['a renderer draws, that asks', { render: { renderer: 'a.b', data: null }, asks: true }, 'question'],
    ['a renderer draws, that does not say so', { render: { renderer: 'a.b', data: null } }, 'question'],
    ['a renderer draws, that asks nothing', { render: { renderer: 'a.b', data: null }, asks: false }, 'idle'],
    ['with a line to accept', { lines: [{ id: 'l', text: 'Tag', actions: [{ id: 'yes', label: 'Yes', icon: 'check' }] }] }, 'question'],
    ['with lines that are decided', { lines: [{ id: 'l', text: 'Tag', actions: [] }] }, 'idle'],
    ['with a field', { reply: { field: 'Answer', send: 'Send' } }, 'question'],
    ['with choices', { kind: 'choices', choices: [{ label: 'Yes' }] }, 'question'],
    ['with an open question', { question: { question: 'Where?' } as never }, 'question'],
    ['with an answered question', { question: { question: 'Where?', answered: {} } as never }, 'idle'],
    ['that is decided', { actions: [] }, 'idle'],
    ['with a link', { actions: [{ id: 'open', label: 'Open', tone: 'link' }] }, 'idle'],
  ])('knows a card %s', (_name, card, expected) => {
    expect(state([message('user'), message('agent', [card])])).toBe(expected);
  });

  it('leaves a card behind once he went on, and puts a dialog first', () => {
    const open = message('agent', [{ asks: true }]);
    expect([state([open, message('user')]), state([open], true)]).toEqual(['idle', 'approval']);
    expect(screenState({ ...controller(pia).value, thread: () => null, busy: () => true }, { dialog: false, menu: false })).toBe('working');
  });
});
