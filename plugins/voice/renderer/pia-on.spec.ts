import { expect, it } from 'vitest';
import { whilePiaIsOn } from './pia-on';

it('has the commands of the chat only while Pia is on, and falls silent when she goes', () => {
  let [on, told] = [false, (): void => undefined];
  const seen: string[] = [];
  const conversations = { piaOn: () => on, onPiaChange: (listener: () => void) => ((told = listener), () => undefined) };
  whilePiaIsOn({ conversations }, () => (seen.push('there'), [() => seen.push('gone')]), () => seen.push('silent'));
  const switched = (to: boolean): void => ((on = to), told());
  expect(seen).toEqual([]);
  switched(true);
  switched(true);
  switched(false);
  switched(true);
  expect(seen).toEqual(['there', 'gone', 'silent', 'there']);
});
