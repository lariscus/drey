import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { describe, expect, it } from 'vitest';
import { isAbortError } from '../../../shared/abort';
import { WindowQuestions, watchWindow } from './window-questions';

function rig() {
  const contents = Object.assign(new EventEmitter(), { isCrashed: () => false });
  const win = { isDestroyed: () => false, webContents: contents } as unknown as BrowserWindow;
  const shown: { event: string; id: string }[] = [];
  const state: { win: BrowserWindow | null } = { win };
  const questions = new WindowQuestions({
    emit: (event, data) => void shown.push({ event, id: (data as { id: string }).id }),
    watchWindow: (gone) => watchWindow(state.win, gone),
  });
  return { questions, contents, shown, state };
}

describe('WindowQuestions', () => {
  it('resolves with the answer and stops watching the window', async () => {
    const { questions, contents, shown } = rig();
    const answer = questions.ask('approval', {}, ['once', 'deny']);
    questions.answer(shown[0]!.id, 'once');
    expect(await answer).toBe('once');
    expect(contents.eventNames()).toEqual([]);
  });

  it.each(['did-navigate', 'render-process-gone', 'destroyed'])('refuses an open question on %s', async (event) => {
    const { questions, contents, shown } = rig();
    const answer = questions.ask('approval', {}, ['once']);
    contents.emit(event);
    expect(await answer).toBeNull();
    // A late answer finds nothing.
    questions.answer(shown[0]!.id, 'always');
    expect(contents.eventNames()).toEqual([]);
  });

  it('refuses at once when there is no window to ask in', async () => {
    const { questions, shown, state } = rig();
    state.win = null;
    expect(await questions.ask('approval', {}, ['once'])).toBeNull();
    expect(shown).toEqual([]);
  });

  it('refuses while the plugin is stopped in the window, and asks again once it starts', async () => {
    const { questions, shown } = rig();
    const open = questions.ask('ticket', {}, [true, false]);
    questions.windowGone();
    expect(await open).toBeNull();
    expect(await questions.ask('ticket', {}, [true, false])).toBeNull();
    questions.windowReady();
    const next = questions.ask('ticket', {}, [true, false]);
    questions.answer(shown.at(-1)!.id, true);
    expect(await next).toBe(true);
  });

  it('goes out of the window with a stopped turn, as cancelled and not as refused', async () => {
    const { questions, contents, shown } = rig();
    const stop = new AbortController();
    const answer = questions.ask('approval', {}, ['once', 'deny'], stop.signal).catch((error: unknown) => error);
    stop.abort();
    expect(isAbortError(await answer)).toBe(true);
    expect(shown.at(-1)).toEqual({ event: 'withdrawn', id: shown[0]!.id });
    expect(contents.eventNames()).toEqual([]);
    expect(isAbortError(await questions.ask('approval', {}, ['once'], stop.signal).catch((error: unknown) => error))).toBe(true);
    expect(shown).toHaveLength(2);
  });

  it('a window that starts refuses the questions of the one before', async () => {
    const { questions } = rig();
    const old = questions.ask('approval', {}, ['once']);
    questions.windowReady();
    expect(await old).toBeNull();
  });

  it.each(['always', true, null, { answer: 'once' }])('refuses the answer %j, which this question does not have', async (value) => {
    const { questions, shown } = rig();
    const answer = questions.ask('approval', {}, ['once', 'deny']);
    questions.answer(shown[0]!.id, value);
    expect(await answer).toBeNull();
  });
});
