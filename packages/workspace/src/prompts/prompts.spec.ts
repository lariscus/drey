import { describe, expect, it } from 'vitest';
import { parseLayerFile } from './layer-file';
import { lineDifference } from './line-difference';
import { OWNER_WRITING } from './owner-writing';
import { PLAIN_WRITING, PLAIN_WRITING_NAME } from './plain-writing';
import { personalPromptsDir, promptLayerDirs } from './prompt-dirs';
import { layerPath, PromptLibrary } from './prompt-layers';
import type { RegisteredWorkspace } from '../registered';

const SHIPPED = { id: 'owner-writing', version: 3, text: 'Default rule.' };

function library(files: Record<string, string>): PromptLibrary {
  return new PromptLibrary({ read: async (path) => files[path] ?? null });
}

describe('the prompt layers (req-842)', () => {
  it('adds the personal layer, then the workspace layer, after the default', async () => {
    const composed = await library({ 'P/owner-writing.md': 'Mine.\r\n', 'W/owner-writing.md': 'This project.' }).compose(SHIPPED, { personal: 'P', workspace: 'W' });
    expect(composed.text).toBe('Default rule.\n\nMine.\n\nThis project.');
    expect(composed.sources.map((source) => `${source.layer}:${source.mode}`)).toEqual(['default:add', 'personal:add', 'workspace:add']);
    expect(composed.notices).toEqual([]);
  });

  it('replaces only when the file says so; an older replaced version gives the notice with the difference', async () => {
    const current = await library({ 'P/owner-writing.md': '---\nmode: replace\ndrey-prompt-version: 3\n---\nMy own rule.' }).compose(SHIPPED, { personal: 'P', workspace: null });
    expect(current.text).toBe('My own rule.');
    expect(current.notices).toEqual([]);
    const old = await library({ 'W/owner-writing.md': '---\nmode: replace\ndrey-prompt-version: 2\n---\nMy own rule.\n' }).compose(SHIPPED, { personal: null, workspace: 'W' });
    expect(old.notices).toEqual([{ id: 'owner-writing', layer: 'workspace', path: 'W/owner-writing.md', replaced: 2, shipped: 3, difference: '- My own rule.\n+ Default rule.', text: 'My own rule.' }]);
    const unnamed = parseLayerFile('---\nmode: replace\n---\nX');
    expect(unnamed).toEqual({ mode: 'replace', replaced: 0, body: 'X' });
  });

  it('a file without a fence, an empty file and a missing folder add nothing odd', async () => {
    expect(parseLayerFile('mode: replace\nplain')).toEqual({ mode: 'add', replaced: 0, body: 'mode: replace\nplain' });
    expect((await library({ 'P/owner-writing.md': '  \n' }).compose(SHIPPED, { personal: 'P', workspace: null })).text).toBe('Default rule.');
    expect((await library({}).compose(SHIPPED, { personal: null, workspace: null })).text).toBe('Default rule.');
  });

  it('the folders: .drey/prompts in New workspaces in and under the main folder of the active (or named) workspace', () => {
    const workspaces = [
      { id: 'a', active: false, sources: [{ kind: 'main', path: 'D:\\Work\\A' }] },
      { id: 'b', active: true, sources: [{ kind: 'main', path: 'D:/Work/B/' }] },
    ] as unknown as RegisteredWorkspace[];
    expect(personalPromptsDir('D:\\Drey')).toBe('D:\\Drey/.drey/prompts');
    expect(personalPromptsDir(null)).toBeNull();
    expect(promptLayerDirs('P', workspaces)).toEqual({ personal: 'P', workspace: 'D:/Work/B/.drey/prompts' });
    expect(promptLayerDirs('P', workspaces, 'a')).toEqual({ personal: 'P', workspace: 'D:\\Work\\A/.drey/prompts' });
    // A ticket in no workspace: the owner's own layer only, never that of the workspace that happens to be open.
    expect(promptLayerDirs('P', workspaces, null)).toEqual({ personal: 'P', workspace: null });
    expect(layerPath('D:/x/', 'owner-writing')).toBe('D:/x/owner-writing.md');
  });

  it('owner-writing is the one owner rule; D-244 (v3): it leaves the language to the one language rule of the prompt, else to his own words', () => {
    expect(OWNER_WRITING.id).toBe('owner-writing');
    expect(OWNER_WRITING.version).toBe(3);
    expect(OWNER_WRITING.text).not.toContain(PLAIN_WRITING_NAME);
    expect(OWNER_WRITING.text).toContain('Write in the language the language rule of this prompt sets; without one, in that of his own words');
    expect(OWNER_WRITING.text).not.toContain('conversation language');
    expect(OWNER_WRITING.text).toContain('(his message, else the order, concept or note), never in that of an engine-generated text; terms');
    expect(OWNER_WRITING.text.startsWith('Writing for the owner.')).toBe(true);
    expect(lineDifference('a\nb', 'a\nc')).toBe('- b\n+ c');
  });

  it('req-973: plain writing is a default of its own, so a layer over the owner rule never touches it', () => {
    expect(PLAIN_WRITING.id).toBe('plain-writing');
    expect(PLAIN_WRITING.version).toBe(1);
    expect(PLAIN_WRITING.text.startsWith(`${PLAIN_WRITING_NAME}. `)).toBe(true);
    // It bans sentence dashes, so it shows none; it rides many prompts, so it stays short.
    expect(PLAIN_WRITING.text).not.toMatch(/—|\s–\s|\s-\s/);
    expect(PLAIN_WRITING.text.split(/\s+/).length).toBeLessThanOrEqual(140);
    expect(PLAIN_WRITING.text).toContain('the conclusion or recommendation on its own line');
    expect(PLAIN_WRITING.text).toContain('several separate points or steps inside one answer or one finding as a list');
    expect(PLAIN_WRITING.text.endsWith('A format the brief spells out wins.')).toBe(true);
    expect(PLAIN_WRITING.text).not.toContain('first where the format allows');
  });
});
