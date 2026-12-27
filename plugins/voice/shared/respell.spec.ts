import { describe, expect, it } from 'vitest';
import { forGermanVoice } from './respell';

describe('English words for a German voice', () => {
  it.each([
    ['Ich habe die Builds gemergt, der gemergte Merge-Request ist im Release.', 'Ich habe die Bilds gemörtscht, der gemörtschte Mörtsch-Request ist im Riliehs.'],
    ['Update und Bugs, deployt.', 'Abdäit und Baggs, dieploit.'],
    ['Die Runde im Gebuild ist rund, die Merge2 und der Debugger sind es nicht.', 'Die Runde im Gebuild ist rund, die Merge2 und der Debugger sind es nicht.'],
  ])('%s', (written, read) => {
    expect(forGermanVoice(written)).toBe(read);
  });
});
