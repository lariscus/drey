import { describe, expect, it } from 'vitest';
import { acceptLanguagesOf } from './accept-languages';

describe('acceptLanguagesOf', () => {
  it('joins the system languages in order, without blanks or repeats', () => {
    expect(acceptLanguagesOf(['de-DE', ' de ', 'en-US', 'de-DE', ''])).toBe('de-DE,de,en-US');
  });
  it('is null without any, so Chromium keeps its own', () => {
    expect(acceptLanguagesOf([])).toBeNull();
  });
});
