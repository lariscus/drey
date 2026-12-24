import { describe, expect, it } from 'vitest';
import { compactContextLine } from './vault-context';

/** An older turn's citations (the removed Vault chip's) replay as one line, never as section text. */
describe('compactContextLine', () => {
  it('lists the citations in one line; none gives none', () => {
    expect(compactContextLine([{ path: 'daily/a.md', heading: 'Motivation', line: 4 }, { path: 'notes/b.md', heading: 'Laufen', line: 9 }])).toBe(
      '[Vault context used for this answer: daily/a.md — Motivation; notes/b.md — Laufen]',
    );
    expect(compactContextLine([])).toBe('');
  });

  it('vault names disambiguate equal paths across vaults', () => {
    expect(compactContextLine([{ vault: 'Privat', path: 'daily/a.md', heading: 'Motivation', line: 4 }, { vault: 'Git', path: 'daily/a.md', heading: 'Klon', line: 2 }])).toBe(
      '[Vault context used for this answer: Privat · daily/a.md — Motivation; Git · daily/a.md — Klon]',
    );
  });
});
