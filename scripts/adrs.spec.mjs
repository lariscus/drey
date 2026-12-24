import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { changeOf, checkRecords } from './adr-check.mjs';
import { formFindings } from './adr-core.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = '0007-bookings.md';

/** A sound record; `over` replaces header values, `options` the text of its section, `context` the first section. */
function record(over = {}, { options = 'None.', context = 'Why.' } = {}) {
  const rows = { Status: 'Accepted', Date: '2026-01-02', 'Decided by': 'Owner', Supersedes: 'none', 'Superseded by': 'none', ...over };
  const [first, ...rest] = Object.entries(rows).map(([name, value]) => `| **${name}** | ${value} |`);
  return ['# 0007. Bookings are stored locally', '', first, '|---|---|', ...rest, '', `## Context\n\n${context}\n\n## Decision drivers\n\n## Options considered\n\n${options}\n\n## Decision\n\n## Consequences\n`].join('\n');
}

const table = (...rows) => ['| Driver \\ Option | A | **One:** a | B | **Two:** b |', '|---|:-:|---|:-:|---|', ...rows].join('\n');

describe('the form of a record', () => {
  it('is quiet on a sound record', () => {
    const options = table('| Fast | **★ 5** | x | – | not recorded |', '| Cheap | 1 | x | **★ 3** | y |', '| **Total** | **★ 6** | | 3 | |');
    expect(formFindings(FILE, record({}, { options }))).toEqual([]);
    expect(formFindings(FILE, record({ Status: 'Deprecated, 2026-02-03: the export is gone' }))).toEqual([]);
    expect(formFindings(FILE, record({ Status: 'Superseded', 'Superseded by': '[ADR-0009](0009-x.md)' }))).toEqual([]);
  });

  it('names a status with a story, a missing row, a wrong date and sections out of order', () => {
    expect(formFindings(FILE, record({ Status: 'Accepted, step 2 is built' }))).toEqual([expect.stringContaining('the status "Accepted, step 2 is built"')]);
    expect(formFindings(FILE, record({ Status: 'Superseded' }))).toEqual([expect.stringContaining('belong together')]);
    expect(formFindings(FILE, record({ Date: 'yesterday' }))).toEqual(['the date is not YYYY-MM-DD']);
    expect(formFindings(FILE, record({ Built: 'yes' }))).toEqual([expect.stringContaining('exactly the rows')]);
    expect(formFindings(FILE, `${record()}\n## Later change\n`)).toEqual([expect.stringContaining('the sections are not')]);
  });

  it('wants every other record named as a link to its own file', () => {
    const named = (context) => formFindings(FILE, record({}, { context }));
    expect(named('[ADR-0003](0003-a.md), [as in ADR-0003](0003-a.md#context) and this ADR-0007.')).toEqual([]);
    expect(named('ADR-0003 and [ADR-0004](0003-a.md).')).toEqual(['ADR-0003 is named without a link to its record', 'ADR-0004 is named without a link to its record']);
  });

  it('takes a link that wraps, one with a title and one written with a space', () => {
    expect(formFindings(FILE, record({}, { context: '[the choice of ADR-0003\nfor it](0003-a.md), [ADR 0003](0003-a.md) and [ADR-0003](0003-a.md "why").' }))).toEqual([]);
  });

  it('reads every table of a record and takes the one row without scores', () => {
    const second = table('| Fast | 1 | x | **★ 2** | y |', '| **Total** | 1 | | **★ 99** | |');
    expect(formFindings(FILE, record({}, { options: `${table('| *Why chosen, or why not* | | x | | y |')}\n\n${second}` }))).toEqual(['the total is 1, 2, the table says otherwise']);
  });

  it('adds the totals up and wants each best score marked', () => {
    const wrong = table('| Fast | **★ 5** | x | 5 | y |', '| **Total** | **★ 6** | | 5 | |');
    expect(formFindings(FILE, record({}, { options: wrong }))).toEqual(['the row Fast does not mark exactly its best scores with ★', 'the total is 5, 5, the table says otherwise']);
    expect(formFindings(FILE, record({}, { options: table('| Fast | **★ 5** | x | 1 | y |') }))).toContain('the decision table does not end with the row **Total**');
  });
});

describe('a change of a decided record', () => {
  it('may touch the status, the successor, where a link leads and the wrapping', () => {
    const before = record({}, { context: 'See [ADR-0003](0003-a.md) for the\nreason.' });
    const after = record({ Status: 'Superseded', 'Superseded by': '[ADR-0009](0009-x.md)' }, { context: 'See [ADR-0003](0003-b.md) for\nthe reason.' });
    expect(changeOf(before, after)).toBeNull();
  });

  it('is reported when it changes the text, revives an ended one or removes it', () => {
    expect(changeOf(record(), record({}, { context: 'Because.' }))).toBe('a decided record was changed: "Why." became "Because."');
    expect(changeOf(record({ Status: 'Rejected' }), record())).toBe('the status went from Rejected to Accepted');
    expect(changeOf(record(), record({ Status: 'Proposed' }))).toBe('the status went from Accepted to Proposed');
    expect(changeOf(record(), record({ Status: 'Rejected' }))).toBe('the status went from Accepted to Rejected');
    const ended = record({ Status: 'Superseded', 'Superseded by': '[ADR-0009](0009-x.md)' });
    expect(changeOf(ended, record({ Status: 'Superseded', 'Superseded by': '[ADR-0010](0010-x.md)' }))).toContain('ADR-0009');
    expect(changeOf(record({}, { context: '[x](https://a.org)' }), record({}, { context: '[x](https://b.org)' }))).toContain('https://b.org');
    expect(changeOf(record(), null)).toBe('a decided record (Accepted) was removed');
    expect(changeOf('# 7. Bookings\n\n## Status\n\n**Accepted**\n', null)).toBe('a record was removed');
  });

  it('is free while the record is proposed, and for an older form that is converted or corrected but not longer', () => {
    expect(changeOf(record({ Status: 'Proposed' }), record({}, { context: 'Because.' }))).toBeNull();
    const old = '# 7. Bookings\n\n## Status\nAccepted\n';
    expect(changeOf(old, record())).toBeNull();
    expect(changeOf(old, old.replace('Bookings', 'Orders'))).toBeNull();
    expect(changeOf(old, `${old}\n## Later change\n\nMore.\n`)).toBe('an older record grew by 4 lines: a later change is a new record');
  });
});

describe('all records and their index', () => {
  let root;
  const put = (rel, text) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  beforeEach(() => void (root = mkdtempSync(path.join(tmpdir(), 'adrs-'))));
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reports a one-sided replacement, a broken link and an index that disagrees', () => {
    const dir = 'docs/09_architecture_decisions';
    put(`${dir}/${FILE}`, record({}, { context: '[gone](gone.md)' }));
    put(`${dir}/0008-next.md`, record({ Supersedes: '[ADR-0007](0007-bookings.md)' }).replace('0007. Bookings', '0008. Orders'));
    put(`${dir}.md`, `| # | Title | Status |\n|---|---|---|\n| [0007](09_architecture_decisions/${FILE}) | Another | Proposed |\n| [0001](09_architecture_decisions/0001-x.md) | X | Accepted |\n`);
    expect(checkRecords(root).map((f) => `${path.posix.basename(f.page)}: ${f.text}`)).toEqual([
      `${FILE}: broken link gone.md`,
      '0008-next.md: it supersedes ADR-0007, and that record does not say so',
      '09_architecture_decisions.md: the title of 0007 is not the one of the record',
      '09_architecture_decisions.md: the status of 0007 is not the one of the record (Accepted)',
      '09_architecture_decisions.md: 0008-next.md has 0 rows, not one',
      '09_architecture_decisions.md: 0001 has no record 0001-x.md',
    ]);
  });

  it('lets a proposal name what it would replace', () => {
    const dir = 'docs/09_architecture_decisions';
    put(`${dir}/${FILE}`, record());
    put(`${dir}/0008-next.md`, record({ Status: 'Proposed', Supersedes: '[ADR-0007](0007-bookings.md)' }).replace('0007. Bookings', '0008. Bookings'));
    put(`${dir}.md`, `| [0007](x/${FILE}) | Bookings are stored locally | Accepted |\n| [0008](x/0008-next.md) | Bookings are stored locally | Proposed |\n`);
    expect(checkRecords(root)).toEqual([]);
  });

  it('finds nothing wrong with the real records', () => {
    expect(checkRecords(repo).map((f) => `${f.page}: ${f.text}`)).toEqual([]);
  });
});
