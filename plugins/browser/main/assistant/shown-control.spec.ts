import { describe, expect, it } from 'vitest';
import type { Control } from '../../shared/controls.js';
import { looksSecret, type PageOf, shownControl } from './shown-control.js';

const field: Control = { id: 'c1', kind: 'text', label: 'Note', now: 'Window seat', form: 0, off: false, secret: false, posts: false };
const shown = (more: Partial<Control>, of: PageOf = 'released'): unknown[] => {
  const { now, filled } = shownControl({ ...field, ...more }, of);
  return [now, filled];
};

describe('what a model hears of a field in a tab of his', () => {
  it('is only that something stands in it, until he or the Assistant filled it in', () => {
    expect([shown({}), shown({ touched: true }), shown({ now: '' })]).toEqual([[undefined, true], ['Window seat', undefined], ['', undefined]]);
  });

  it('is a choice, a tick, a date and a short number', () => {
    const of = [{ kind: 'choice', now: 'Pier' }, { kind: 'tick', now: 'yes' }, { kind: 'date', now: '2027-07-03' }, { kind: 'number', now: '2' }, { kind: 'number', now: '48121630' }] as const;
    expect(of.map((one) => shown(one)[0])).toEqual(['Pier', 'yes', '2027-07-03', '2', undefined]);
  });

  it.each(['4111 1111 1111 1111', 'DE89 3704 0044 0532 0130 00', 'sk-live-4f9a8b7c6d5e', 'Key: 9f8a7b6c5d4e3f2a1b0c'])('is never "%s", whoever filled it in', (value) => {
    expect(shown({ now: value, touched: true })).toEqual([undefined, true]);
  });

  it('is no choice that looks like one, neither the one that stands there nor another to take', () => {
    const [card, key] = ['4111 1111 1111 1111', 'sk-live-1234567890abcdefgh'];
    const choice = (now: string, more: Partial<Control> = {}): unknown => shownControl({ ...field, kind: 'choice', now, options: ['Pier', card, key], ...more }, 'released');
    expect(choice(card)).toEqual({ id: 'c1', kind: 'choice', label: 'Note', filled: true, options: ['Pier'] });
    expect(choice('Pier')).toEqual({ id: 'c1', kind: 'choice', label: 'Note', now: 'Pier', options: ['Pier'] });
    expect(choice('***', { secret: true })).not.toHaveProperty('options');
  });

  it('is every text in an app on this computer that he released with everything, but no secret', () => {
    expect([shown({}, 'app'), shown({ kind: 'number', now: '48121630' }, 'app')]).toEqual([['Window seat', undefined], ['48121630', undefined]]);
    expect([shown({ now: '4111 1111 1111 1111' }, 'app'), shown({ now: 'sk-live-4f9a8b7c6d5e' }, 'app'), shown({ secret: true, now: '***' }, 'app')]).toEqual([[undefined, true], [undefined, true], [undefined, true]]);
  });

  it('is not held back for a plain text', () => {
    expect(['Window seat, please', '12:30 to 15:00 on 2027-07-03', 'robin@post.example', 'Please move booking 4812 to the later ferry'].map(looksSecret)).toEqual([false, false, false, false]);
  });

  it('is nothing of a secret one, and in a tab of the Assistant’s no text at all', () => {
    expect([shown({ secret: true, now: '***', touched: true }), shown({ touched: true }, 'theirs')]).toEqual([[undefined, true], [undefined, undefined]]);
  });
});
