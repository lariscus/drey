import { describe, expect, it } from 'vitest';
import { KnownAddresses } from './known-addresses';

const HIT = 'https://ferries.example/fares?day=3';

describe('the addresses a conversation knows', () => {
  it('are those it met, to the last letter, and those of no other conversation', () => {
    const known = new KnownAddresses();
    known.addText('a', `1. Fares\n   ${HIT}\n   The fares`);
    expect([HIT, `${HIT}4`, 'https://ferries.example/fares', 'https://ferries.example/Fares?day=3', `${HIT}#4812`].map((address) => known.has('a', address, []))).toEqual([true, false, false, false, false]);
    expect(known.has('b', HIT, [])).toBe(false);
  });

  it('are those the owner wrote himself, and after a restart no others', () => {
    const known = new KnownAddresses();
    expect(known.has('a', HIT, [`Look at ${HIT}, please.`])).toBe(true);
    expect(known.has('a', 'https://ferries.example/fares?day=4', [`Look at ${HIT}, please.`])).toBe(false);
    expect(known.has('a', 'no address', ['no address'])).toBe(false);
  });
});
