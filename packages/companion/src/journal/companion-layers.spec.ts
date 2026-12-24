import { focusBlock, isJournalDay, journalIndexLine, journalReadText, PRECEDENCE_LINE } from './companion-layers';
import { journalEntriesOf } from './journal-section';

describe('companion layers (req-542)', () => {
  it('states the precedence in one line: owner, focus, memory, journal', () => {
    expect(PRECEDENCE_LINE.split('\n')).toHaveLength(1);
    const order = ["owner's prompt", 'focus', 'memory', 'journal'].map((word) => PRECEDENCE_LINE.indexOf(word));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(PRECEDENCE_LINE).not.toContain('—');
  });

  it('focus.md as its block; nothing for an absent or blank file', () => {
    expect(focusBlock('Export by Friday.\r\n')).toBe('## Focus\n\nWhat occupies the owner now:\n\nExport by Friday.');
    expect(focusBlock(null)).toBe('');
    expect(focusBlock(' \n ')).toBe('');
  });

  it('the index line names the days once, oldest first', () => {
    expect(journalIndexLine(['2026-11-25', '2026-11-23', '2026-11-25'])).toBe('Journal: entries on 2026-11-23, 2026-11-25. Read a day with journal_read.');
    expect(journalIndexLine([])).toBe('Journal: no entries in the last 7 days.');
  });

  it('journal_read answers the entries, none, or no note', () => {
    expect(journalReadText('2026-11-23', ['- A.', '- B.'])).toBe('Journal of 2026-11-23:\n- A.\n- B.');
    expect(journalReadText('2026-11-23', [])).toBe('No journal entries on 2026-11-23.');
    expect(journalReadText('2026-11-23', null)).toBe('There is no daily note for 2026-11-23.');
  });

  it('takes only real days', () => {
    expect(isJournalDay('2026-11-23')).toBe(true);
    expect(isJournalDay('2026-02-30')).toBe(false);
    expect(isJournalDay('23.11.2026')).toBe(false);
    expect(isJournalDay(20261123)).toBe(false);
  });
});

describe('journalEntriesOf (req-542)', () => {
  it('reads the list lines under ## Pia as the note holds them, up to the next heading', () => {
    const note = '# Day\r\n\r\nText.\r\n\r\n## Pia\r\n\r\n- One ([T-1](x)).\r\nprose the owner added\r\n* Two.\r\n### Deeper\r\n- Three.\r\n## Later\r\n- Not hers.\r\n';
    expect(journalEntriesOf(note)).toEqual(['- One ([T-1](x)).', '* Two.', '- Three.']);
  });

  it('is empty without the section or the note', () => {
    expect(journalEntriesOf('# Day\n\n- a task\n')).toEqual([]);
    expect(journalEntriesOf(null)).toEqual([]);
  });
});
