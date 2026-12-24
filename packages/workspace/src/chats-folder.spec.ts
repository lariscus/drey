import { describe, expect, it } from 'vitest';
import { DEFAULT_CHATS_DIR, isUnderChatsDir, normalizeChatsDir, parseWorkspace, readChatsDir, readMainFolderPath, serializeWorkspace } from './index';

describe('readChatsDir — the workspace chats folder (req-599)', () => {
  it('keeps a nested folder with spaces and turns Windows separators into /', () => {
    expect(readChatsDir('6 - Ressources\\AI Chats')).toEqual({ ok: true, folder: '6 - Ressources/AI Chats' });
    expect(readChatsDir('  /6 - Ressources//AI Chats/ ')).toEqual({ ok: true, folder: '6 - Ressources/AI Chats' });
  });

  it('reads empty as the default', () => {
    expect(readChatsDir('')).toEqual({ ok: true, folder: DEFAULT_CHATS_DIR });
    expect(readChatsDir('   ')).toEqual({ ok: true, folder: 'chats' });
  });

  it.each([
    ['C:\\Users\\me\\chats'],
    ['\\\\nas\\share\\chats'],
    ['../outside'],
    ['notes/./chats'],
    ['.hidden/chats'],
    ['trailing. /x'],
    ['bad|name'],
    ['projects/tickets'],
  ])('refuses %s with a sentence', (written) => {
    const reading = readChatsDir(written);
    expect(reading.ok).toBe(false);
    expect(reading.ok ? '' : reading.problem).toContain('"chats: ');
  });

  it('normalizes a refused folder to the default', () => {
    expect(normalizeChatsDir('../x')).toBe('chats');
    expect(normalizeChatsDir(undefined)).toBe('chats');
    expect(normalizeChatsDir('AI Chats\\')).toBe('AI Chats');
  });
});

describe('isUnderChatsDir', () => {
  it('matches the folder and below, case-insensitively, on segment boundaries', () => {
    const dir = '6 - Ressources/AI Chats';
    expect(isUnderChatsDir('6 - Ressources/AI Chats/2026/11/a.md', dir)).toBe(true);
    expect(isUnderChatsDir('6 - ressources/ai chats/a.md', dir)).toBe(true);
    expect(isUnderChatsDir('6 - Ressources/AI Chats', dir)).toBe(true);
    expect(isUnderChatsDir('6 - Ressources/AI Chatsworth/a.md', dir)).toBe(false);
    expect(isUnderChatsDir('chats/2026/11/old.md', dir)).toBe(false);
    expect(isUnderChatsDir('chats/a.md', 'chats')).toBe(true);
    expect(isUnderChatsDir('archive/chats/a.md', 'chats')).toBe(false);
  });
});

describe('chats: in the definition', () => {
  const fallback = { id: 'work', name: 'Work' };

  it('round-trips a configured folder', () => {
    const parsed = parseWorkspace('---\nid: work\nname: Work\nchats: 6 - Ressources\\AI Chats\n---\n', fallback);
    expect(parsed.problems).toEqual([]);
    expect(parsed.definition.chats).toBe('6 - Ressources/AI Chats');
    const again = parseWorkspace(serializeWorkspace(parsed.definition), fallback);
    expect(again.definition.chats).toBe('6 - Ressources/AI Chats');
  });

  it('leaves the default out, and says why a refused folder was dropped', () => {
    expect(parseWorkspace('---\nid: work\nchats: chats\n---\n', fallback).definition.chats).toBeUndefined();
    const refused = parseWorkspace('---\nid: work\nchats: ../elsewhere\n---\n', fallback);
    expect(refused.definition.chats).toBeUndefined();
    expect(refused.problems).toHaveLength(1);
  });
});

describe('note folders in the definition (req-600)', () => {
  const text = (front: string): string => `---\nid: drey\nname: Drey\n${front}\n---\n`;

  it('reads daily, templates and prompts and writes them back', () => {
    const { definition, problems } = parseWorkspace(text('daily: Journal\\\\2026\ntemplates: /Vorlagen/\nprompts: Vorlagen/AI Prompts'), { id: 'drey', name: 'Drey' });
    expect(problems).toEqual([]);
    expect(definition.daily).toBe('Journal/2026');
    expect(definition.templates).toBe('Vorlagen');
    expect(definition.prompts).toBe('Vorlagen/AI Prompts');
    expect(parseWorkspace(serializeWorkspace(definition), { id: 'drey', name: 'Drey' }).definition).toEqual(definition);
  });

  it('leaves an absent or empty key out (the device setting applies)', () => {
    const { definition } = parseWorkspace(text('daily: ""'), { id: 'drey', name: 'Drey' });
    expect(definition.daily).toBeUndefined();
    expect(definition.templates).toBeUndefined();
    expect(serializeWorkspace(definition)).not.toContain('daily');
  });

  it('refuses a folder outside the main folder with a problem line', () => {
    const { definition, problems } = parseWorkspace(text('templates: C:\\\\Vorlagen\nprompts: ../prompts'), { id: 'drey', name: 'Drey' });
    expect(definition.templates).toBeUndefined();
    expect(definition.prompts).toBeUndefined();
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain('templates:');
  });

  it('reads every key through the same rules as chats', () => {
    expect(readMainFolderPath('daily', '  ')).toEqual({ ok: true, folder: '' });
    expect(readMainFolderPath('daily', 'notes\\.hidden').ok).toBe(false);
    expect(readMainFolderPath('templates', 'a//b/')).toEqual({ ok: true, folder: 'a/b' });
  });
});
