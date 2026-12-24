// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { ask } from './dialogs';

afterEach(() => document.body.replaceChildren());

/** Asks, with a host whose dialog ends by `beside()` as by a press beside it. */
function asked() {
  let beside: () => void = () => undefined;
  const api = {
    i18n: { t: (key: string) => key },
    ui: {
      showModal: (mount: (box: HTMLElement) => void, options?: { onClose?: () => void }) => {
        const box = document.body.appendChild(document.createElement('div'));
        beside = () => {
          if (box.isConnected) {
            box.remove();
            options?.onClose?.();
          }
        };
        mount(box);
        return beside;
      },
    },
  } as unknown as DreyPluginApi;
  return { answer: ask(api, 'Delete?', 'The stash goes.', [{ label: 'Delete', value: 'drop' }]), beside: () => beside() };
}

describe('a question of the Git panel', () => {
  it('is a Cancel when he presses beside it', async () => {
    const { answer, beside } = asked();
    beside();
    expect(await answer).toBeNull();
  });

  it('gives the answer pressed, and closes', async () => {
    const { answer } = asked();
    [...document.querySelectorAll('button')].find((button) => button.textContent === 'Delete')!.click();
    expect(await answer).toBe('drop');
    expect(document.body.childElementCount).toBe(0);
  });
});
