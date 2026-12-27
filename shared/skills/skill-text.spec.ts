import { describe, expect, it } from 'vitest';
import { hidesText, newSkillText, parsePrompt, parseSkill, skillSlug } from './index';

describe('a prompt file', () => {
  it.each([
    ['title, description and text', '# Tidy up\n\n> Sorts a raw note\n\nSort it.\n\n- a\n', { name: 'Tidy up', line: 'Sorts a raw note', body: 'Sort it.\n\n- a' }],
    ['Windows line ends', '# T\r\n> D\r\nBody\r\n', { name: 'T', line: 'D', body: 'Body' }],
    ['a byte order mark before the title', '\ufeff# T\nBody', { name: 'T', line: '', body: 'Body' }],
    ['no title: the file name', 'Only text', { name: 'tidy', line: '', body: 'Only text' }],
    ['a quote further down stays in the text', '# T\nText\n> quote', { name: 'T', line: '', body: 'Text\n> quote' }],
    ['a frontmatter is text', '---\na: b\n---\n# T', { name: 'tidy', line: '', body: '---\na: b\n---\n# T' }],
  ])('%s', (_case, text, read) => {
    expect(parsePrompt('templates/prompts/tidy.md', text)).toEqual(read);
  });
});

describe('a part of the text a rendered view does not show', () => {
  it.each(['a <!-- b -->', '<details>\nb\n</details>', 'a %% b %%', '> [!note]- Title\n> b', '[a](https://example.org/b)', '[[a|b]]', '[a]: b', '```mermaid\n%% b\n```', '```js b\na\n```'])('%j', (text) => {
    expect(hidesText(text)).toBe(true);
  });

  it('is in none of what a skill usually has', () => {
    expect(hidesText('# Reports\n\n- One page, 5 < 6, 10 % off.\n- [ ] A `path`, a [[Note]], **bold**.\n\n| a | b |\n|---|---|\n\n```js\nx\n```\n\n> [!note] Shown\n> all')).toBe(false);
  });
});

describe('a SKILL.md', () => {
  const path = 'templates/prompts/reports/SKILL.md';

  it('gives its heading, its description on one line, and the text without the frontmatter; rights and scripts are not looked at', () => {
    const text = '---\nname: reports\ndescription: |\n  A report\n  to keep.\nallowed-tools: web_search\n---\n\n# Reports\n\nOne page.\n';
    expect(parseSkill(path, text)).toEqual({ name: 'Reports', line: 'A report to keep.', body: '# Reports\n\nOne page.' });
  });

  it('is written so that it reads back, whatever signs are in the line', () => {
    const text = newSkillText({ name: 'Holiday planning', line: 'Trips: days, "places"; not: work # travel', body: '---\nname: x\n---\n# Holiday\n\n## Form\n\n- Short.' });
    expect(text).toMatch(/^---\nname: holiday-planning\n/);
    expect(parseSkill(path, text)).toEqual({ name: 'Holiday planning', line: 'Trips: days, "places"; not: work # travel', body: '# Holiday planning\n\n## Form\n\n- Short.' });
  });

  it.each([['Übergabe & Größe', 'uebergabe-groesse'], ['../..', 'skill'], ['Café', 'cafe'], ['Con', 'skill-con'], ['a'.repeat(80), 'a'.repeat(48)]])('%s lies in the folder %s', (name, slug) => {
    expect(skillSlug(name)).toBe(slug);
  });
});
