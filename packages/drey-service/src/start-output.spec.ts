import { describe, expect, it } from 'vitest';
import { StartOutput } from './start-output';

describe('what the service prints', () => {
  it.each([
    [true, ['starting']],
    [false, ['starting', 'later']],
  ])('to a file (%s): the start alone, else every line', (toFile, expected) => {
    const lines: string[] = [];
    const output = new StartOutput((line) => lines.push(line), toFile);
    output.write('starting');
    output.startOver();
    output.write('later');
    expect(lines).toEqual(expected);
  });
});
