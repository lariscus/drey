import { describe, expect, it } from 'vitest';
import { ReadTabs } from './read-tabs';

const SITE = 'https://ferries.example';
const NEW = { marked: false, brought: false };

describe('of which sites a conversation read tabs', () => {
  it('counts another site, port or scheme as other, and the same one not', () => {
    const reads = new ReadTabs();
    reads.begin('a', NEW);
    expect(reads.isMixed('a', SITE)).toBe(false);
    reads.read('a', `${SITE}/my-trip`);
    expect(reads.isMixed('a', SITE)).toBe(false);
    expect([`${SITE}:8443`, 'http://ferries.example'].map((site) => reads.isMixed('a', site))).toEqual([true, true]);
    reads.read('a', 'https://mail.example/');
    expect(reads.isMixed('a', SITE)).toBe(true);
  });

  it('takes one that read tabs before Drey started, or that nobody knows, for one that read others', () => {
    const reads = new ReadTabs();
    reads.begin('a', { marked: true, brought: false });
    reads.begin('b', NEW);
    reads.answered('b');
    reads.begin('b', { marked: true, brought: false }); // its own list marked it
    expect([reads.isMixed('a', SITE), reads.isMixed('b', SITE), reads.isMixed('c', SITE)]).toEqual([true, false, true]);
  });

  it('takes one that got the record of another chat for one that read others, also after a call of its own', () => {
    const reads = new ReadTabs();
    for (const chat of ['by a note', 'by a tool', 'marked first', 'never']) {
      reads.begin(chat, NEW);
      if (chat !== 'marked first') {
        reads.read(chat, SITE);
        reads.answered(chat);
      }
    }
    reads.begin('by a note', { marked: true, brought: true });
    reads.bring('by a tool');
    reads.begin('by a tool', { marked: true, brought: false });
    reads.begin('marked first', { marked: true, brought: false });
    reads.begin('never', { marked: true, brought: false });
    expect(['by a note', 'by a tool', 'marked first', 'never'].map((chat) => reads.isMixed(chat, SITE))).toEqual([true, true, true, false]);
  });
});
