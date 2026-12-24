import { describe, expect, it } from 'vitest';
import { parsePromptFile } from '../renderer/prompts';
import { SEED_PROMPTS, folderExists, promptsToSeed, type SeedTreeEntry } from './seed-prompts';

const tree = (...entries: SeedTreeEntry[]): SeedTreeEntry[] => entries;
const dir = (relativePath: string, ...children: SeedTreeEntry[]): SeedTreeEntry => ({ relativePath, type: 'directory', children });
const file = (relativePath: string): SeedTreeEntry => ({ relativePath, type: 'file' });

describe('the seed prompts (req-481, the owner\'s choice A)', () => {
  it('are written only when the prompts folder does not exist and the vault was never seeded', () => {
    const vault = tree(file('notes/a.md'), dir('templates', file('templates/daily.md')));
    expect(folderExists(vault, 'templates/prompts')).toBe(false);
    expect(promptsToSeed('templates/prompts', false, false).map((p) => p.path)).toEqual([
      'templates/prompts/structure-note.md',
      'templates/prompts/autotag.md',
    ]);
  });

  it('never over an existing folder: an empty one counts, so does one with files in it', () => {
    const empty = tree(dir('templates', dir('templates/prompts')));
    const filled = tree(dir('templates', dir('templates/prompts', file('templates/prompts/mine.md'))));
    expect(folderExists(empty, 'templates/prompts/')).toBe(true);
    expect(folderExists(filled, 'templates\\prompts')).toBe(true);
    expect(promptsToSeed('templates/prompts', true, false)).toEqual([]);
  });

  it('never after a deletion: a vault seeded once is never seeded again', () => {
    expect(promptsToSeed('templates/prompts', false, true)).toEqual([]);
    expect(promptsToSeed('', false, false)).toEqual([]);
  });

  it('are prompt files the picker reads: a title, a description and a body without placeholders', () => {
    for (const prompt of SEED_PROMPTS) {
      const entry = parsePromptFile(`templates/prompts/${prompt.file}`, prompt.text);
      expect(entry.description).not.toBe('');
      expect(entry.body).not.toContain('{{');
    }
    expect(parsePromptFile('p/structure-note.md', SEED_PROMPTS[0]!.text).title).toBe('Structure note (lossless)');
    expect(parsePromptFile('p/autotag.md', SEED_PROMPTS[1]!.text).title).toBe('Autotag');
  });
});
