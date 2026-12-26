import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_TEXT_MAX_CHARS } from './guide-registry';
import { manualGuide, partsOf } from './manual-guide';

const MANUAL = readFileSync('docs/manual/manual.md', 'utf8');
const read = (chapter?: string) => manualGuide(async () => MANUAL).text({ vaultIds: [], signal: new AbortController().signal, ...(chapter === undefined ? {} : { chapter }) });

describe('the manual as a guide', () => {
  it('begins with its table of contents, headings inside a code block left out', async () => {
    const contents = await read();
    expect(contents).toContain('\n7. Tags and search\n   - Tags\n');
    expect(contents).not.toMatch(/Meeting summary|Building block view|\{#/);
  });

  it('gives a chapter by its number or heading, and a section by its heading or anchor, without the pictures', async () => {
    const byNumber = await read('7');
    expect(byNumber).toMatch(/^## 7\. Tags and search\n/);
    expect(byNumber).toContain('### Manage tags');
    expect(byNumber).not.toContain('](img/');
    expect(await read('Tags and Search')).toBe(byNumber);
    expect(await read('settings-workspace')).toMatch(/^### Workspace\n/);
  });

  it('says what there is when a name fits nothing or several parts', async () => {
    expect(await read('teleport')).toMatch(/^Error: the manual has no chapter "teleport"\.\n\n[\s\S]*1\. First steps/);
    expect(await read('the assistant can')).toMatch(/^### What the Assistant can read/);
    expect(await read('settings and')).toMatch(/^Error/);
    expect(await read('assistant')).toMatch(/^Error: several parts/);
  });

  it('fits every chapter into one reading', () => {
    const tooLong = partsOf(MANUAL).filter(({ text }) => text.length > GUIDE_TEXT_MAX_CHARS).map(({ title }) => title);
    expect(tooLong).toEqual([]);
  });
});
