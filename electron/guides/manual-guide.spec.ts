import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_TEXT_MAX_CHARS } from './guide-registry';
import { manualGuide, partsOf, readingOf } from './manual-guide';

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

  it('gives of a chapter too long for one reading the beginning and its sections, each of which can be read', async () => {
    const long = `# Drey\n\n## 1. Short\nA.\n\n## 2. Long\nIt begins.\n\n### One {#one}\n${'a'.repeat(GUIDE_TEXT_MAX_CHARS - 100)}\n\n### Two\n${'b'.repeat(200)}\n\n## 3. After\n### Three\nC.\n`;
    const guide = (chapter: string) => manualGuide(async () => long).text({ vaultIds: [], signal: new AbortController().signal, chapter });
    expect(await guide('2')).toBe('## 2. Long\nIt begins.\n\nThis chapter is read section by section, with guide_read and a heading as `chapter`:\n- One\n- Two');
    expect(await guide('one')).toMatch(/^### One\na{100}/);
  });

  it('fits every part of the manual into one reading', () => {
    const parts = partsOf(MANUAL);
    expect(parts.filter((part) => readingOf(parts, part).length > GUIDE_TEXT_MAX_CHARS).map(({ title }) => title)).toEqual([]);
  });
});
