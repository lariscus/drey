import { expect, it } from 'vitest';
import { Floor } from './floor';

it('tells the window that had it, once, and never the one that takes it', () => {
  const lost: number[] = [];
  const floor = new Floor((windowId) => void lost.push(windowId));
  [1, 1, 2, 2, 1].forEach((windowId) => floor.take(windowId));
  expect(lost).toEqual([1, 2]);
});
