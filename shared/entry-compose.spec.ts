import { CLASSIC_ENTRY_PATTERN } from './app-config';
import {
  composeCapture,
  composeEntry,
  EMPTY_ENTRY_DRAFT,
  formatEntryMeta,
  substituteEntryTemplate,
} from './entry-compose';

/** A user's own entry.md shape: heading, a rule, the tags, then the body. */
const RULED_ENTRY_PATTERN = '## {{time}}{{title}}\n---\n{{tags}}\n\n{{content}}';

const at = new Date(2026, 8, 26, 6, 12);

const parts = (over: Partial<Parameters<typeof substituteEntryTemplate>[1]> = {}) => ({
  time: '06:12',
  date: '2026-09-26',
  datetime: '2026-09-26T06:12:00',
  title: '',
  tags: '',
  content: '',
  ...over,
});

describe('substituteEntryTemplate', () => {
  it('drops placeholder-only lines that render empty', () => {
    expect(substituteEntryTemplate(CLASSIC_ENTRY_PATTERN, parts())).toBe('## 06:12');
    expect(substituteEntryTemplate(CLASSIC_ENTRY_PATTERN, parts({ content: 'body' }))).toBe(
      '## 06:12\nbody',
    );
  });

  it('collapses blank runs and trims, keeping a literal single blank line', () => {
    expect(
      substituteEntryTemplate(
        RULED_ENTRY_PATTERN,
        parts({ title: ' — X', tags: '#a', content: 'B' }),
      ),
    ).toBe('## 06:12 — X\n---\n#a\n\nB');
  });

  it('removes a trailing rule line (topic-only Ruled entry)', () => {
    expect(substituteEntryTemplate(RULED_ENTRY_PATTERN, parts({ title: ' — X' }))).toBe(
      '## 06:12 — X',
    );
    expect(substituteEntryTemplate(RULED_ENTRY_PATTERN, parts())).toBe('## 06:12');
  });
});

describe('composeEntry (Classic template)', () => {
  it('writes the documented shape: heading, text, tag meta line', () => {
    const text = composeEntry(
      {
        topic: 'Rollout-Sync',
        text: 'Kurzes Sync mit Team zu Rollout-Plan, Risiken bei DB-Migration besprochen.',
        tags: ['daily', 'arbeit'],
      },
      CLASSIC_ENTRY_PATTERN,
      at,
    );
    expect(text).toBe(
      '## 06:12 — Rollout-Sync\n' +
        'Kurzes Sync mit Team zu Rollout-Plan, Risiken bei DB-Migration besprochen.\n' +
        '#daily #arbeit',
    );
  });

  it('drops the topic when blank and the meta line when nothing is tagged', () => {
    expect(composeEntry({ ...EMPTY_ENTRY_DRAFT, text: 'lklk' }, CLASSIC_ENTRY_PATTERN, at)).toBe(
      '## 06:12\nlklk',
    );
    expect(composeEntry({ ...EMPTY_ENTRY_DRAFT, tags: ['foo'] }, CLASSIC_ENTRY_PATTERN, at)).toBe(
      '## 06:12\n#foo',
    );
  });

  it('is a bare heading for a fully empty draft', () => {
    expect(composeEntry(EMPTY_ENTRY_DRAFT, CLASSIC_ENTRY_PATTERN, at)).toBe('## 06:12');
    expect(composeEntry(EMPTY_ENTRY_DRAFT, RULED_ENTRY_PATTERN, at)).toBe('## 06:12');
  });

  it('normalises a leading `#` the user may have typed into a chip', () => {
    expect(formatEntryMeta({ ...EMPTY_ENTRY_DRAFT, tags: ['#a', 'b'] })).toBe('#a #b');
  });
});

describe('composeEntry (Ruled template)', () => {
  it('writes heading / rule / tags / blank / body', () => {
    expect(
      composeEntry(
        { topic: 'Urlaub-Ideen', text: 'Mallorca oder Kroatien.', tags: ['urlaub', 'planung'] },
        RULED_ENTRY_PATTERN,
        at,
      ),
    ).toBe('## 06:12 — Urlaub-Ideen\n---\n#urlaub #planung\n\nMallorca oder Kroatien.');
  });
});

describe('composeCapture', () => {
  it('keeps the text as it was typed, placeholders and blank lines too', () => {
    expect(composeCapture('\n  a {{time}}\r\n\n\n\n$& b \n\n', '## {{time}}{{title}}\n{{content}}', at)).toBe('## 06:12\n  a {{time}}\n\n\n\n$& b');
  });

  it('puts the text below a block that has no place for it', () => {
    expect(composeCapture('text', '### {{time}}', at)).toBe('### 06:12\ntext');
  });
});
