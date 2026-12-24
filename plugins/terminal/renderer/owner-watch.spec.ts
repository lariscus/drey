// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { watchOwner } from './owner-watch';

/** A shell that starts slowly must not take the keys from what the owner does by then. */

const panel = document.createElement('div');
const note = document.createElement('textarea');
document.body.append(panel, note);
const key = (target: Element, init: KeyboardEventInit): boolean => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
let stop: () => void = () => undefined;
afterEach(() => stop());

it('knows that he types in a note, and that he came back to the panel', () => {
  const owner = watchOwner(() => panel);
  stop = owner.stop;
  expect(owner.wentOn()).toBe(false);
  key(note, { key: 'a' });
  expect(owner.wentOn()).toBe(true);
  panel.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(owner.wentOn()).toBe(false);
});

it('takes the chord that opened the terminal, still held, for nothing else', () => {
  const owner = watchOwner(() => panel);
  stop = owner.stop;
  key(note, { key: '`', ctrlKey: true, repeat: true });
  key(note, { key: 'Control', ctrlKey: true });
  expect(owner.wentOn()).toBe(false);
});
