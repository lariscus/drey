// @vitest-environment jsdom
import { beforeAll, expect, it, vi } from 'vitest';
import { hearTyping, isWritten } from './written.js';

const heard = new Map<string, EventListener>();
const field = document.createElement('input');
const other = document.createElement('input');
/** An event of the browser itself: no script can make one, so the listeners are asked. */
const comes = (type: string, target: Element, isTrusted = true): void => heard.get(type)?.({ type, isTrusted, composedPath: () => [target] } as unknown as Event);
const types = (text: string): boolean => {
  field.value = text;
  comes('input', field);
  return isWritten(field, text);
};

beforeAll(() => {
  vi.spyOn(globalThis, 'addEventListener').mockImplementation(((type: string, listener: EventListener) => void heard.set(type, listener)) as never);
  hearTyping((element) => (element as HTMLInputElement).value);
});

it.each(['keydown', 'keypress', 'paste', 'drop', 'compositionupdate'])('a text is his with %s in that field, and only as he left it', async (type) => {
  comes(type, field);
  expect([types(`by ${type}`), isWritten(field, 'something else')]).toEqual([true, false]);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(types(`later than ${type}`)).toBe(false);
});

it('a change that a script makes look typed is not his', () => {
  expect(types('by a script')).toBe(false);
  comes('keypress', other);
  expect(types('while he types elsewhere')).toBe(false);
  comes('keypress', field, false);
  expect(types('with a key of the script')).toBe(false);
});
