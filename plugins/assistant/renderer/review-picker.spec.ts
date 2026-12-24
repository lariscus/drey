// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, ReviewProfile } from '../../../shared/plugin-api/renderer';
import { openReviewPicker, pickedProfiles } from './review-picker';

const PROFILES: readonly ReviewProfile[] = [
  { id: 'a', label: 'Architecture review', instructions: '' },
  { id: 'u', label: 'UX review', instructions: '' },
  { id: 'i', label: 'Implementation review', instructions: '' },
];

function fakeApi() {
  const host = document.createElement('div');
  const closed = vi.fn();
  const api = {
    i18n: { t: (key: string) => key },
    ui: {
      icon: () => document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
      showModal: (mount: (el: HTMLElement) => void) => {
        mount(host);
        return closed;
      },
    },
  } as unknown as Pick<DreyPluginApi, 'i18n' | 'ui'>;
  return { api, host, closed };
}

describe('req-698: the pick of Review', () => {
  it('keeps the list order whatever the order of the clicks', () => {
    expect(pickedProfiles(PROFILES, new Set(['i', 'a'])).map((p) => p.id)).toEqual(['a', 'i']);
  });

  it('opens with nothing picked and Review disabled; checks rows; Review starts the picked ones and closes', () => {
    const { api, host, closed } = fakeApi();
    const onStart = vi.fn();
    openReviewPicker(api, PROFILES, onStart);
    const rows = [...host.querySelectorAll<HTMLButtonElement>('.assistant-review-row')];
    const start = host.querySelector<HTMLButtonElement>('.assistant-review-start')!;
    expect(rows.map((r) => r.textContent)).toEqual(['Architecture review', 'UX review', 'Implementation review']);
    expect(rows.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(start.disabled).toBe(true);
    expect(document.activeElement === rows[0] || !host.isConnected).toBe(true);

    rows[2].click();
    rows[1].click();
    rows[1].click();
    expect(rows[2].getAttribute('aria-checked')).toBe('true');
    expect(rows[1].getAttribute('aria-checked')).toBe('false');
    expect(start.disabled).toBe(false);
    start.click();
    expect(onStart).toHaveBeenCalledWith([PROFILES[2]]);
    expect(closed).toHaveBeenCalled();
  });

  it('says there are no profiles when none is registered', () => {
    const { api, host } = fakeApi();
    openReviewPicker(api, [], vi.fn());
    expect(host.querySelector('.assistant-picker-empty')?.textContent).toBe('assistant.review.none');
  });
});
