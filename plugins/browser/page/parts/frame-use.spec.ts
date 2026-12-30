// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { frameUse, type FrameUse } from './frame-use.js';

vi.useFakeTimers();
const heard = new Map<string, EventListener>();
vi.spyOn(globalThis, 'addEventListener').mockImplementation(((type: string, listener: EventListener) => void heard.set(type, listener)) as never);
const comes = (type: string, isTrusted = true): void => heard.get(type)?.({ type, isTrusted, target: window } as unknown as Event);
const activation = { isActive: false };
Object.defineProperty(navigator, 'userActivation', { value: activation });

let frame: HTMLIFrameElement;
let said: FrameUse[];
const waits = (): boolean => {
  const next = frameUse();
  void next?.then((how) => said.push(how));
  return next !== null;
};
const focusGoesIn = async (): Promise<void> => {
  frame.focus();
  comes('blur');
  await vi.advanceTimersByTimeAsync(0);
};
beforeEach(async () => {
  document.body.innerHTML = '<p>Trip</p><iframe></iframe>';
  frame = document.querySelector('iframe')!;
  activation.isActive = false;
  said = [];
  await vi.advanceTimersByTimeAsync(10_000);
});

it('tells of the focus that goes into a frame, a second time too', async () => {
  expect([waits(), waits()]).toEqual([true, false]);
  comes('blur');
  await vi.advanceTimersByTimeAsync(0);
  expect(said).toEqual([]);
  await focusGoesIn();
  expect(said).toEqual(['focus']);
  waits();
  expect(document.activeElement).toBe(document.body);
  await focusGoesIn();
  expect(said).toEqual(['focus', 'focus']);
});

it('tells of a press in a frame that takes no focus, and not of the same one again', async () => {
  waits();
  activation.isActive = true;
  await vi.advanceTimersByTimeAsync(300);
  expect(said).toEqual(['counted']);
  waits();
  await vi.advanceTimersByTimeAsync(4500);
  activation.isActive = false;
  await vi.advanceTimersByTimeAsync(5000);
  expect(said).toEqual(['counted']);
});

it('says nothing of letters that come into a field of the page: the browser counts them as a press', async () => {
  waits();
  comes('beforeinput');
  activation.isActive = true;
  await vi.advanceTimersByTimeAsync(5000);
  activation.isActive = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(said).toEqual([]);
});

it('says nothing of a press in the page itself, but of one in a frame soon after it', async () => {
  waits();
  comes('mousedown');
  activation.isActive = true;
  await vi.advanceTimersByTimeAsync(5000);
  expect(said).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000); // it still counts, so there was another one
  expect(said).toEqual(['counted']);
});
