import { describe, expect, it } from 'vitest';
import type { FilingState } from '../../../shared/plugin-api';
import { FILE_REPORT_TOOL, REPORTS_MAX, ReportDesk } from './report-tool';

const desk = (state: (path: string) => FilingState = () => 'free', looked: string[] = []) =>
  new ReportDesk({
    filing: { check: async ({ vaultId, path }) => (looked.push(`${vaultId}:${path}`), state(path)) },
    mayReadPrivate: false,
    vaults: [{ id: 'v1', name: 'Home', active: true }, { id: 'v2', name: 'Work', active: false }],
    turn: 'r',
  });
const call = (path: string, extra: Record<string, unknown> = {}): string => JSON.stringify({ path, text: '# T\n\nBody.', why: 'Fits.', ...extra });

describe('file_report', () => {
  it('keeps the report for the card and writes nothing', async () => {
    const one = desk();
    expect(await one.run(call('Research/Models'))).toMatch(/^The report is handed over/);
    expect(one.entries()).toEqual([{ kind: 'report', id: 'r-1', vault: 'v1', path: 'Research/Models.md', why: 'Fits.', text: '# T\n\nBody.', state: 'open' }]);
  });

  it('a name that is taken, a closed folder and a bad name are errors that name the next step', async () => {
    const one = desk((path) => (path.startsWith('closed/') ? 'closed' : path.includes('?') ? 'invalid' : 'taken'));
    expect(await one.run(call('a.md'))).toMatch(/^Error: there is a note at a\.md already.*another file name/);
    expect(await one.run(call('closed/a.md'))).toMatch(/^Error: .*another folder/);
    expect(await one.run(call('a?.md'))).toMatch(/^Error: .*no path/);
    expect(one.entries()).toEqual([]);
  });

  it('finds the vault by id, name or the label of a listing, and refuses another', async () => {
    const looked: string[] = [];
    const one = desk(undefined, looked);
    await one.run(call('/a.md', { vault: 'Work' }));
    await one.run(call('v2:b\\c.md'));
    expect(looked).toEqual(['v2:a.md', 'v2:b/c.md']);
    expect(await one.run(call('a.md', { vault: 'x' }))).toMatch(/^Error: there is no vault "x"/);
  });

  it('refuses cut arguments and an empty text', async () => {
    const one = desk();
    expect(await one.run('{"path":"a.md","text":"# T')).toMatch(/^Error: .*cut off/);
    expect(await one.run(call('a.md', { text: ' ' }))).toMatch(/^Error: `text`/);
    expect(await one.run(call('Research/'))).toMatch(/^Error: `path`/);
  });

  it('the same place again is the better version; more than the limit is refused', async () => {
    const one = desk();
    await one.run(call('a.md'));
    await one.run(call('A.md', { text: 'Better.' }));
    expect(one.entries().map(({ id, text }) => [id, text])).toEqual([['r-1', 'Better.']]);
    for (let n = 1; n < REPORTS_MAX; n++) {
      await one.run(call(`b${n}.md`));
    }
    expect(await one.run(call('c.md'))).toMatch(/^Error/);
    expect(one.entries()).toHaveLength(REPORTS_MAX);
  });

  it('the record of the call does not hold the text a second time, but while none was taken it does', async () => {
    const one = desk();
    const entry = { kind: 'call' as const, id: 'c', name: FILE_REPORT_TOOL, arguments: call('a.md') };
    expect(one.withoutTexts([entry])).toEqual([entry]);
    await one.run(call('a.md'));
    expect(JSON.stringify(one.withoutTexts([entry]))).not.toContain('Body.');
  });
});
