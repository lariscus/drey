import { describe, expect, it } from 'vitest';
import { inTemplateFolder, templateFolderPrefixes } from './template-folders';

describe('the folders of patterns', () => {
  it('are the literal templates folder and the configured ones, slashes trimmed', () => {
    expect(templateFolderPrefixes('')).toEqual(['templates/']);
    expect(templateFolderPrefixes(['templates', 'prompts'])).toEqual(['templates/', 'prompts/']);
    expect(templateFolderPrefixes(['/meta/patterns/', 'meta/prompts'])).toEqual(['templates/', 'meta/patterns/', 'meta/prompts/']);
  });

  it('decide by the path below the vault', () => {
    expect(inTemplateFolder('prompts/review.md', ['templates', 'prompts'])).toBe(true);
    expect(inTemplateFolder('templates/a.md', 'meta/patterns')).toBe(true);
    expect(inTemplateFolder('notes/review.md', ['templates', 'prompts'])).toBe(false);
  });
});
