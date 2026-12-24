// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mount as mountOver, pia, settle, withResizeObserver } from './composer-fixtures';

/** The composer's microphone (Windows voice typing), from the Assistant's spec (req-940). */

withResizeObserver({ beforeAll, afterAll });
let destroy: () => void = () => undefined;
const clear = (): void => {
  destroy();
  destroy = () => undefined;
  document.body.textContent = '';
};
afterEach(clear);

function mount(available: boolean, outcome: { ok: true } | { ok: false; error: string } = { ok: true }) {
  /** Where the focus stood at each press. */
  const focusedAtStart: (Element | null)[] = [];
  const start = vi.fn(() => {
    focusedAtStart.push(document.activeElement);
    return Promise.resolve(outcome);
  });
  const { panel, composer } = mountOver(pia, { api: { dictation: { available, start } } });
  destroy = () => composer.destroy();
  return {
    mic: panel.querySelector<HTMLButtonElement>('.mic')!,
    input: panel.querySelector<HTMLElement>('.cm-content')!,
    line: panel.querySelector<HTMLElement>('.composer-dictation')!,
    start,
    focusedAtStart,
  };
}

describe('the composer’s microphone', () => {
  it('shows where voice typing exists, and is hidden elsewhere', () => {
    expect(mount(true).mic.hidden).toBe(false);
    clear();
    expect(mount(false).mic.hidden).toBe(true);
  });

  it('is named for what it presses', () => {
    const { mic } = mount(true);
    expect([mic.title, mic.getAttribute('aria-label')]).toEqual(['Dictate (Win+H)', 'Dictate']);
  });

  it('puts the focus in the input before the key goes out', async () => {
    const { mic, input, start, focusedAtStart } = mount(true);
    mic.focus();
    mic.click();
    await settle();
    expect(start).toHaveBeenCalledTimes(1);
    expect(focusedAtStart).toEqual([input]);
    expect(document.activeElement).toBe(input);
  });

  it('says so under the input when voice typing did not start, and clears it on the next good press', async () => {
    const { mic, line, start } = mount(true, { ok: false, error: 'spawn ENOENT' });
    mic.click();
    await settle();
    expect([line.hidden, line.textContent]).toEqual([false, 'Dictation did not start. Press Win+H, or type.']);
    start.mockResolvedValueOnce({ ok: true });
    mic.click();
    await settle();
    expect(line.hidden).toBe(true);
  });
});
