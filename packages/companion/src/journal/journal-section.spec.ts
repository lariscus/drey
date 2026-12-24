import { describe, expect, it } from 'vitest';
import { journalEntriesOf, journalLine, withJournal } from './journal-section';

const fact = (sentence: string, label = 'T-0042') => ({ sentence, source: { label, target: `drey://vault/Tickets/tickets/archive/${label}.md` } });

describe('journal section (req-550)', () => {
  it('words a fact as one list line with its source link, em dashes made commas', () => {
    expect(journalLine(fact('"Export" is done — at last.'))).toBe('- "Export" is done, at last. ([T-0042](drey://vault/Tickets/tickets/archive/T-0042.md))');
  });

  it('writes the bare label when the source has no link', () => {
    expect(journalLine({ sentence: 'Gone.', source: { label: 'T-0099', target: '' } })).toBe('- Gone. (T-0099)');
  });

  it('adds the section at the end of a note that has none, line ends kept', () => {
    const note = '# 2026-11-26\r\n\r\nStandup um 10.\r\n';
    expect(withJournal(note, [fact('A is done.')])).toBe(
      '# 2026-11-26\r\n\r\nStandup um 10.\r\n\r\n## Pia\r\n\r\n- A is done. ([T-0042](drey://vault/Tickets/tickets/archive/T-0042.md))\r\n',
    );
  });

  it('req-556: skips a fact whose line her section already holds', () => {
    const once = withJournal('# Day\n', [fact('A is done.')]);
    expect(withJournal(once, [fact('A is done.')])).toBe(once);
    const twice = withJournal(once, [fact('A is done.'), fact('B is done.', 'T-0002')]);
    expect(twice.match(/A is done\./g)).toHaveLength(1);
    expect(twice).toContain('- B is done. ([T-0002]');
  });

  it('appends under her heading and leaves everything else as it was', () => {
    const note = ['# Day', '', '## Pia', '', '- Old one. ([T-0001](x))', '', '## Aufgaben', '- Lesen #task', ''].join('\n');
    const out = withJournal(note, [fact('B is done.', 'T-0002'), fact('C failed.', 'T-0003')]);
    expect(out.split('\n')).toEqual([
      '# Day',
      '',
      '## Pia',
      '',
      '- Old one. ([T-0001](x))',
      '- B is done. ([T-0002](drey://vault/Tickets/tickets/archive/T-0002.md))',
      '- C failed. ([T-0003](drey://vault/Tickets/tickets/archive/T-0003.md))',
      '',
      '## Aufgaben',
      '- Lesen #task',
      '',
    ]);
  });

  it('keeps a deeper heading inside her section and puts a blank line under an empty heading', () => {
    const note = ['## Pia', '### Morgen', '- x', '# Next'].join('\n');
    expect(withJournal(note, [fact('D.')]).split('\n')).toEqual(['## Pia', '### Morgen', '- x', '- D. ([T-0042](drey://vault/Tickets/tickets/archive/T-0042.md))', '# Next']);
    expect(withJournal('## Pia', [fact('E.')]).split('\n')).toEqual(['## Pia', '', '- E. ([T-0042](drey://vault/Tickets/tickets/archive/T-0042.md))']);
  });

  it('changes nothing without facts', () => {
    expect(withJournal('# Day\n', [])).toBe('# Day\n');
  });
});

/**
 * D-289 (owner, 2026-12-14): `journalEntriesOf` is the one place a turn gets the journal, remote
 * turn included (`journal_read`). Whatever stands outside her `## Pia` section must never come back.
 */
describe('journalEntriesOf: only her section (D-289)', () => {
  const OWNER_BEFORE = '- OWNER-BEFORE secret';
  const OWNER_AFTER = '- OWNER-AFTER secret';

  it('returns nothing of the owner text before the heading, nor of the frontmatter', () => {
    const note = ['---', 'mood: OWNER-FRONT', '---', '# 2026-12-14', OWNER_BEFORE, '', '## Pia', '', '- Hers.', ''].join('\n');
    expect(journalEntriesOf(note)).toEqual(['- Hers.']);
  });

  it('ends at the next level-two heading and at a level-one heading', () => {
    const other = ['## Pia', '- Hers.', '', '## Other', OWNER_AFTER].join('\n');
    expect(journalEntriesOf(other)).toEqual(['- Hers.']);
    const top = ['## Pia', '- Hers.', '', '# Top', OWNER_AFTER].join('\n');
    expect(journalEntriesOf(top)).toEqual(['- Hers.']);
    const none = ['## Pia', '## Other', OWNER_AFTER].join('\n');
    expect(journalEntriesOf(none)).toEqual([]);
  });

  it('keeps a nested ### sub inside her section', () => {
    const note = ['## Pia', '- One.', '### sub', '- Two.', '## Other', OWNER_AFTER].join('\n');
    expect(journalEntriesOf(note)).toEqual(['- One.', '- Two.']);
  });

  it('reads the first section only: a second ## Pia heading is a heading that ends the first', () => {
    const note = ['## Pia', '- First.', '## Pia', '- Second.'].join('\n');
    expect(journalEntriesOf(note)).toEqual(['- First.']);
  });

  it('returns nothing when the note has no heading of hers, or no note', () => {
    expect(journalEntriesOf(['# Day', OWNER_BEFORE, '## Pia nearby', OWNER_AFTER, '### Pia'].join('\n'))).toEqual([]);
    expect(journalEntriesOf('')).toEqual([]);
    expect(journalEntriesOf(null)).toEqual([]);
  });

  it('holds with CRLF line ends: nothing outside the section, no carriage return in an entry', () => {
    const note = ['# Day', OWNER_BEFORE, '', '## Pia', '', '- Hers.', '### sub', '- Also hers.', '', '## Other', OWNER_AFTER, ''].join('\r\n');
    expect(journalEntriesOf(note)).toEqual(['- Hers.', '- Also hers.']);
  });

  it('returns list lines only, never the owner prose that sits in her section', () => {
    expect(journalEntriesOf(['## Pia', 'A line the owner typed.', '- Hers.'].join('\n'))).toEqual(['- Hers.']);
  });
});
