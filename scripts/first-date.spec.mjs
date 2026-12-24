import { expect, it } from 'vitest';

it('the worker has written its first date before any test (test-support/first-date.ts, D-229)', () => {
  expect(globalThis.dreyFirstDatePaid).toBe(true);
});
