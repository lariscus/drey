import { expect, it } from 'vitest';
import { textOf } from './report';

it('quotes a sentence with the name in it, and does not say that the plan wants it', () => {
  const item = { kind: 'new-component' as const, level: 'stop' as const, name: 'ShownLog', place: 'src/log.ts', planned: '', standing: 'not_planned' as const, seen: '', mentioned: 'We build no ShownLog here.', line: 0 };
  const text = textOf({ verdict: 'differs', items: [item], unread: [], beside: [], notes: [], base: 'a', head: 'b', planned: 'changes', lineOf: () => 1 });
  expect(text).toContain('  - new component ShownLog in src/log.ts:1: A sentence of the plan contains the name: "We build no ShownLog here."\n');
});
