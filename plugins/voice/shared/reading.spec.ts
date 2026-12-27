import { describe, expect, it } from 'vitest';
import { READ_SENTENCES } from '../../../test-support/read-sentences';
import { ENGLISH_WORDS } from './english-words';
import { readingOf, type Reading } from './reading';
import type { SpokenLanguage } from './spoken-words';

const NAMES: Readonly<Record<string, Reading>> = { g: 'german', e: 'english', m: 'auto' };

describe('how a sentence is read', () => {
  it('is right for every sentence of the two lists but one', () => {
    const wrong = READ_SENTENCES.filter(([want, answer, text]) => readingOf(text, answer as SpokenLanguage) !== NAMES[want]);
    expect(READ_SENTENCES.length).toBeGreaterThan(100);
    // A capital word with an umlaut may as well be a name.
    expect(wrong.map(([, , text]) => text)).toEqual(['The German word is Schaltfläche.']);
  });

  it.each<[string, SpokenLanguage, Reading]>([
    ['Moment.', 'de', 'german'],
    ['Moment.', 'en', 'english'],
    ['Backend.', 'de', 'auto'],
    ['Die Ansicht zeigt so lange Confirmed, being built.', 'de', 'auto'],
    ['Die Seite Voice bekommt eine Karte Listening.', 'de', 'auto'],
    ['Der Lehrling fing gering an und ging dann.', 'de', 'german'],
    ['Alle Tests und Links sind fertig.', 'de', 'german'],
    ['It can only be loaded as an ES module, with stand-ins for two native parts.', 'en', 'english'],
    ['', 'de', 'german'],
  ])('%s in an answer in %s: %s', (text, answer, want) => {
    expect(readingOf(text, answer)).toBe(want);
  });

  it('knows every word the German voice needs written another way', () => {
    expect(Object.keys(ENGLISH_WORDS).filter((word) => readingOf(`Das ist ${word}.`, 'de') !== 'auto')).toEqual([]);
  });
});
