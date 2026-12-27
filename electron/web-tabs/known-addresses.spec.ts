import { describe, expect, it } from 'vitest';
import { KnownAddresses } from './known-addresses';

const HIT = 'https://ferries.example/fares?day=3';

describe('the addresses a conversation knows', () => {
  it('are those it met, to the last letter, and those of no other conversation', () => {
    const known = new KnownAddresses();
    known.addFound('a', [HIT]);
    expect([HIT, `${HIT}4`, 'https://ferries.example/fares', 'https://ferries.example/Fares?day=3', `${HIT}#4812`].map((address) => known.standing('a', address, []))).toEqual(['open', 'unknown', 'unknown', 'unknown', 'unknown']);
    expect(known.standing('b', HIT, [])).toBe('unknown');
  });

  it('that only a page names stay apart, until a search or he names them too', () => {
    const known = new KnownAddresses();
    known.addLinked('a', [HIT]);
    expect([known.standing('a', HIT, []), known.standing('a', HIT, [HIT])]).toEqual(['linked', 'open']);
    known.addFound('a', [HIT]);
    expect(known.standing('a', HIT, [])).toBe('open');
  });

  it('are those the owner wrote himself, and after a restart no others', () => {
    const known = new KnownAddresses();
    expect(known.standing('a', HIT, [`Look at ${HIT}, please.`])).toBe('open');
    expect(known.standing('a', 'https://ferries.example/fares?day=4', [`Look at ${HIT}, please.`])).toBe('unknown');
    expect(known.standing('a', 'no address', ['no address'])).toBe('unknown');
  });
});
