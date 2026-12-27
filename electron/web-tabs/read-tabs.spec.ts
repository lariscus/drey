import { describe, expect, it } from 'vitest';
import { ReadTabs } from './read-tabs';

const SITE = 'https://ferries.example';

describe('of which sites a conversation read tabs', () => {
  it('counts another site, port or scheme as other, and the same one not', () => {
    const reads = new ReadTabs();
    reads.begin('a', false);
    expect(reads.isMixed('a', SITE)).toBe(false);
    reads.read('a', `${SITE}/my-trip`);
    expect(reads.isMixed('a', SITE)).toBe(false);
    expect([`${SITE}:8443`, 'http://ferries.example'].map((site) => reads.isMixed('a', site))).toEqual([true, true]);
    reads.read('a', 'https://mail.example/');
    expect(reads.isMixed('a', SITE)).toBe(true);
  });

  it('takes one that read tabs before Drey started, or that nobody knows, for one that read others', () => {
    const reads = new ReadTabs();
    reads.begin('a', true);
    reads.begin('b', false);
    reads.begin('b', true); // its own list marked it meanwhile
    expect([reads.isMixed('a', SITE), reads.isMixed('b', SITE), reads.isMixed('c', SITE)]).toEqual([true, false, true]);
  });
});
