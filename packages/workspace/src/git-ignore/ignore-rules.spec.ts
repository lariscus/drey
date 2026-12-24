import { describe, expect, it } from 'vitest';
import { growsWithLength } from '../../../../test-support/growth';
import { bytesOf, foldAscii, parseIgnoreFile, ruleMatches } from './ignore-rules';

/** Whether the last line of `text` that names `path` ignores it. */
function ignores(text: string, path: string, isFolder = false, foldCase = false): boolean {
  const spelled = foldCase ? foldAscii(bytesOf(path)) : bytesOf(path);
  const rule = [...parseIgnoreFile(text, foldCase)].reverse().find((candidate) => ruleMatches(candidate, spelled, isFolder));
  return rule !== undefined && !rule.negated;
}

describe('the lines of a .gitignore', () => {
  it('skips comments and empty lines, and takes an escaped # or ! as a name', () => {
    expect(parseIgnoreFile('\uFEFF# all\r\n\r\n   \n#x', false)).toEqual([]);
    expect(ignores('\\#a.md', '#a.md')).toBe(true);
    expect(ignores('\\!a.md', '!a.md')).toBe(true);
  });

  it('drops trailing spaces but an escaped one', () => {
    expect(ignores('a.md   ', 'a.md')).toBe(true);
    expect(ignores('a\\   ', 'a ')).toBe(true);
    expect(ignores('a\\\\ ', 'a\\')).toBe(true);
  });

  it('counts the last line that matches, so ! takes a file back in', () => {
    expect(ignores('*.md\n!keep.md', 'keep.md')).toBe(false);
    expect(ignores('!keep.md\n*.md', 'keep.md')).toBe(true);
  });

  it('matches a name at any depth and an anchored pattern from its folder only', () => {
    expect(ignores('node_modules', 'a/b/node_modules', true)).toBe(true);
    expect(ignores('/build', 'build', true)).toBe(true);
    expect(ignores('/build', 'a/build', true)).toBe(false);
    expect(ignores('docs/api', 'x/docs/api', true)).toBe(false);
  });

  it('matches folders only where the line ends in a slash', () => {
    expect(ignores('out/', 'out', true)).toBe(true);
    expect(ignores('out/', 'out', false)).toBe(false);
  });

  it('takes ** for any number of folders', () => {
    expect(ignores('**/tmp', 'a/b/tmp', true)).toBe(true);
    expect(ignores('**/tmp', 'tmp', true)).toBe(true);
    expect(ignores('a/**/b', 'a/b')).toBe(true);
    expect(ignores('a/**/b', 'a/x/y/b')).toBe(true);
    expect(ignores('a/**', 'a/x/y')).toBe(true);
    expect(ignores('a/**', 'a', true)).toBe(false);
  });

  it('keeps * and ? inside one name', () => {
    expect(ignores('docs/*.md', 'docs/a.md')).toBe(true);
    expect(ignores('docs/*.md', 'docs/x/a.md')).toBe(false);
    expect(ignores('?.md', 'ab.md')).toBe(false);
  });

  it('reads character classes', () => {
    expect(ignores('[a-c].md', 'b.md')).toBe(true);
    expect(ignores('[!a-c].md', 'b.md')).toBe(false);
    expect(ignores('[]x].md', '].md')).toBe(true);
    expect(ignores('v[[:digit:]].md', 'v7.md')).toBe(true);
    expect(ignores('[abc.md', '[abc.md')).toBe(false);
    expect(ignores('[[:nothing:]]', 'a')).toBe(false);
  });

  it('takes a slash inside brackets for one of their characters', () => {
    expect(ignores('/[a/b]c', 'bc')).toBe(true);
    expect(ignores('/x[a/b]c', 'x/c')).toBe(false);
  });

  it('drops a CR at the end of every line, the last one included', () => {
    expect(ignores('a.md\r\nb.md\r', 'a.md')).toBe(true);
    expect(ignores('a.md\r\nb.md\r', 'b.md')).toBe(true);
  });

  it('counts bytes: an umlaut has no other case and is two ?', () => {
    expect(ignores('Ü.md', 'ü.md', false, true)).toBe(false);
    expect(ignores('ü.md', 'ü.md', false, true)).toBe(true);
    expect(ignores('?.md', 'ü.md')).toBe(false);
    expect(ignores('??.md', 'ü.md')).toBe(true);
  });

  it('takes three stars between slashes for two', () => {
    expect(ignores('***/a.md', 'x/y/a.md')).toBe(true);
  });

  it('folds case only where the disk does', () => {
    expect(ignores('Build', 'build', true, false)).toBe(false);
    expect(ignores('BUILD', 'build', true, true)).toBe(true);
  });

  it.each<[string, number, (size: number) => string, (text: string) => boolean]>([
    ['many stars over a long name', 16_000, (size) => 'a'.repeat(size), (text) => ignores(`${'*a'.repeat(2000)}b`, text)],
    ['many folder stars over a deep path', 1000, (size) => `${'a/'.repeat(size)}c`, (text) => ignores(`${'**/a/'.repeat(100)}b`, text)],
    ['a line with a long run of spaces', 200_000, (size) => `x${' '.repeat(size)}y`, (text) => ignores(text, 'x')],
  ])('reads %s in time that grows with the length', (_, size, textOf, run) => {
    expect(run(textOf(size))).toBe(false);
    expect(growsWithLength(run, textOf, size)).toMatchObject({ linear: true });
  });
});
