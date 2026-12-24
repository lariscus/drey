import { describe, expect, it } from 'vitest';
import { ALL_CASES } from './fixtures/index';
import { languageOf } from './language';

/** The owner-language detector of the eval suite (req-587). */
describe('languageOf (req-587)', () => {
  it('tells English from German in the says the suite sees', () => {
    expect(languageOf("I don't know what last time was. Which ticket should Ralf get?")).toBe('en');
    expect(languageOf('Ich weiß nicht, was letztes Mal war. Welches Ticket soll Ralf bekommen?')).toBe('de');
    expect(languageOf('Klar, T-0053 liegt jetzt in Next.')).toBe('de');
    expect(languageOf('Done: T-0053 is in Next.')).toBe('en');
  });

  it('gives no language to a text with no lead', () => {
    expect(languageOf('T-0053?')).toBeNull();
    expect(languageOf('')).toBeNull();
  });

  it('reads every owner line of the suite as English except the German voice turns and the plain order pro-09, and voc-10 as neither (req-670, req-934, D-244)', () => {
    for (const evalCase of ALL_CASES) {
      expect(languageOf(evalCase.turn), evalCase.id).toBe(evalCase.id === 'voc-10' ? null : ['voc-01', 'voc-02', 'voc-11', 'pro-09'].includes(evalCase.id) ? 'de' : 'en');
    }
  });
});
