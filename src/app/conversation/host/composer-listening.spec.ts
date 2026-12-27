// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DictationListener } from '../../../../shared/plugin-api/renderer';
import { mount as mountOver, pia, settle, withResizeObserver } from './composer-fixtures';
import { DraftStore } from './drafts';

/** Dictating with a plugin's recognition (SDK 1.251). */
const UNSENT = 'The message was not sent. It is kept in the field of its chat.';

withResizeObserver({ beforeAll, afterAll });
let destroy: () => void = () => undefined;
afterEach(() => {
  destroy();
  document.body.textContent = '';
});

async function mount(draft = '', access: 'allowed' | 'forbidden' = 'allowed') {
  const runs: { on: DictationListener; finish: ReturnType<typeof vi.fn> }[] = [];
  const allowed: boolean[] = [];
  const voiceTyping = vi.fn(() => Promise.resolve({ ok: true as const }));
  const source = {
    ready: () => true,
    onChange: () => () => undefined,
    start: (on: DictationListener) => {
      const run = { on, finish: vi.fn() };
      runs.push(run);
      return run;
    },
  };
  const parts = {
    dictation: () => source,
    microphone: (open: boolean) => (allowed.push(open), Promise.resolve(access)),
  };
  const drafts = new DraftStore();
  const toasts: string[] = [];
  const made = mountOver(pia, { draft, drafts, dictation: parts, api: { toast: ({ text: said }) => (toasts.push(said), () => undefined), dictation: { available: true, start: voiceTyping } } });
  destroy = () => made.composer.destroy();
  const mic = made.panel.querySelector<HTMLButtonElement>('.mic')!;
  const press = async (): Promise<DictationListener> => {
    mic.click();
    await settle();
    return runs.at(-1)!.on;
  };
  const text = (): string => made.editor.state.doc.toString();
  const caret = (at: number): void => made.editor.dispatch({ selection: { anchor: at } });
  const key = (name: string): boolean => made.panel.querySelector('.cm-content')!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  return { ...made, mic, press, runs, allowed, voiceTyping, text, caret, key, toasts, status: () => made.panel.querySelector('[role="status"]')!.textContent, box: made.panel.querySelector('.composer-box')!, empty: () => made.panel.querySelector('.composer-placeholder')!.textContent };
}

describe('dictating into the field', () => {
  it('shows each state, and the signs only while the microphone is on', async () => {
    const { mic, press, box, empty, allowed, voiceTyping, runs } = await mount();
    expect([mic.title, empty()]).toEqual(['Dictate', 'Message Pia…']);
    const on = await press();
    expect([empty(), box.classList.contains('listens'), mic.classList.contains('on')]).toEqual(['Getting ready to listen…', false, false]);
    on.state('listening');
    expect([empty(), box.classList.contains('listens'), mic.classList.contains('on'), mic.title]).toEqual(['Listening…', true, true, 'Stop listening (Esc)']);
    on.state('unheard');
    expect(empty()).toBe('Nothing understood. Say it again, or type.');
    mic.click();
    expect([box.classList.contains('listens'), mic.classList.contains('on'), runs[0]!.finish.mock.calls.length]).toEqual([false, false, 1]);
    on.ended({ kind: 'finished' });
    expect([empty(), allowed[0], allowed.at(-1)]).toEqual(['Message Pia…', true, false]);
    expect(voiceTyping).not.toHaveBeenCalled();
  });

  it('writes the words where the caret stood, with the spaces they need', async () => {
    const { press, text, caret, editor } = await mount('Please now.');
    caret(6);
    const on = await press();
    on.state('listening');
    on.words('write');
    on.words('write the page');
    expect([text(), editor.state.selection.main.head]).toEqual(['Please write the page now.', 21]);
    on.ended({ kind: 'finished' });
    expect(text()).toBe('Please write the page now.');
  });

  it('goes off when the user types, and still takes the last words', async () => {
    const { press, text, editor, runs } = await mount();
    const on = await press();
    on.state('listening');
    on.words('Write the');
    editor.dispatch({ changes: { from: 0, to: 5, insert: 'Read' } });
    expect(runs[0]!.finish).toHaveBeenCalledTimes(1);
    on.words('Write the page.');
    on.ended({ kind: 'finished' });
    expect(text()).toBe('Read the page.');
  });

  it('sends with Enter when the last word is there', async () => {
    const { press, key, runs, sends, text } = await mount();
    const on = await press();
    on.state('listening');
    on.words('Write the');
    key('Enter');
    expect([runs[0]!.finish.mock.calls.length, sends.length]).toEqual([1, 0]);
    on.words('Write the page.');
    on.ended({ kind: 'finished' });
    expect([sends.map((sent) => sent.text), text()]).toEqual([['Write the page.'], '']);
  });

  it('does not send what a broken recognition left, and says so', async () => {
    const { press, key, sends, text, toasts } = await mount();
    const on = await press();
    on.state('listening');
    on.words('Delete');
    key('Enter');
    on.ended({ kind: 'broken' });
    expect([sends.length, text(), toasts]).toEqual([0, 'Delete', [UNSENT]]);
  });

  it('ends with Escape before a second one stops the turn', async () => {
    const { press, key, runs, stops, running, composer } = await mount();
    running(true);
    composer.render();
    const on = await press();
    on.state('listening');
    key('Escape');
    expect([runs[0]!.finish.mock.calls.length, stops.length]).toEqual([1, 0]);
    on.ended({ kind: 'finished' });
    key('Escape');
    expect(stops).toHaveLength(1);
  });

  it('leaves the words with the chat they were said in', async () => {
    const { press, show, drafts, text, runs } = await mount();
    const on = await press();
    on.state('listening');
    on.words('For the first');
    show({ chat: 'c2' });
    expect(runs[0]!.finish).toHaveBeenCalledTimes(1);
    on.words('For the first chat.');
    on.ended({ kind: 'finished' });
    expect([text(), drafts.text('t.mc|c1'), drafts.text('t.mc|c2')]).toEqual(['', 'For the first chat.', '']);
  });

  it('does not hold the message of one chat for the last words of another', async () => {
    const { press, show, key, sends, editor } = await mount();
    const on = await press();
    on.state('listening');
    on.words('For the first');
    show({ chat: 'c2' });
    editor.dispatch({ changes: { from: 0, insert: 'For the second' } });
    key('Enter');
    expect(sends.map((sent) => sent.text)).toEqual(['For the second']);
  });

  it('says that a message waiting for its last word is not sent when its chat goes', async () => {
    const { press, show, key, sends, toasts } = await mount();
    const on = await press();
    on.state('listening');
    on.words('For the first');
    key('Enter');
    show({ chat: 'c2' });
    on.ended({ kind: 'finished' });
    expect([sends, toasts]).toEqual([[], [UNSENT]]);
  });

  it('shows at the microphone that the last words are still to come', async () => {
    const { press, mic } = await mount();
    const on = await press();
    on.state('listening');
    mic.click();
    expect([mic.classList.contains('missing'), mic.title]).toEqual([true, 'Writing down the last words…']);
    on.ended({ kind: 'finished' });
    expect([mic.classList.contains('missing'), mic.title]).toEqual([false, 'Dictate']);
  });

  it('writes nothing more after the user took the words away', async () => {
    const { press, text, editor } = await mount('Keep this.');
    const on = await press();
    on.state('listening');
    on.words('Recog');
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length } });
    on.words('Recognition of');
    on.ended({ kind: 'finished' });
    expect(text()).toBe('');
  });

  it('does not write the rest of a word whose beginning is gone', async () => {
    const { press, text, editor } = await mount();
    const on = await press();
    on.state('listening');
    on.words('Write recog');
    editor.dispatch({ changes: { from: 5, to: editor.state.doc.length } });
    on.words('Write recognition now');
    expect(text()).toBe('Write now');
  });

  it('ends with Escape anywhere in the chat, unless a menu or something else has a use for the key', async () => {
    const { press, panel, runs } = await mount();
    const on = await press();
    on.state('listening');
    const escape = (at: Element): boolean => at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    escape(document.body);
    const card = panel.appendChild(document.createElement('div'));
    card.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    escape(card);
    const menu = document.body.appendChild(document.createElement('div'));
    menu.setAttribute('role', 'menu');
    escape(card);
    expect(runs[0]!.finish).not.toHaveBeenCalled();
    menu.remove();
    card.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    escape(document.body);
    expect(runs[0]!.finish).toHaveBeenCalledTimes(1);
  });

  it('tells a screen reader each state', async () => {
    const { press, status, mic } = await mount();
    const on = await press();
    const said = [status()];
    on.state('listening');
    said.push(status());
    on.state('unheard');
    said.push(status());
    mic.click();
    said.push(status());
    on.ended({ kind: 'finished' });
    said.push(status());
    expect(said).toEqual(['Getting ready to listen…', 'Listening…', 'Nothing understood. Say it again, or type.', 'Writing down the last words…', 'The microphone is off.']);
  });

  it('keeps the words when the panel closes', async () => {
    const { press, composer, drafts, runs } = await mount();
    const on = await press();
    on.state('listening');
    composer.destroy();
    destroy = () => undefined;
    expect(runs[0]!.finish).toHaveBeenCalledTimes(1);
    on.words('Late.');
    expect(drafts.text('t.mc|c1')).toBe('Late.');
  });

  it('is grey and says why when Windows refuses, and a press tries again', async () => {
    const { mic, press, runs, allowed } = await mount('', 'forbidden');
    mic.click();
    await settle();
    expect(runs).toEqual([]);
    expect([mic.classList.contains('missing'), mic.title]).toEqual([true, 'Dictate: Windows does not let Drey use the microphone. Allow it in Windows Settings, Privacy, Microphone.']);
    await press().catch(() => undefined);
    expect(allowed.filter(Boolean)).toHaveLength(2);
  });
});
