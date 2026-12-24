import { describe, expect, it } from 'vitest';
import { parseRegisteredWorkspaces, parseWorkspace, serializeWorkspace } from './index';
import {
  conversationLanguageOf,
  conversationLanguageRule,
  languagesOf,
  projectLanguageKeyOf,
  projectLanguageOf,
  projectLanguageOfWorkspace,
  readConversationLanguage,
} from './language';

const fallback = { id: 'w', name: 'W' };

describe('D-244: the language of a text addressed to the owner', () => {
  it('is that of his message, and the fallback only without one or when it cannot be told', () => {
    const rule = conversationLanguageRule('German');
    expect(rule.startsWith('in the language of the message of his you answer; ')).toBe(true);
    expect(rule).toMatch(/you answer none .* or its language cannot be told .*, in German$/);
  });
});

describe('req-934: the project language in the workspace file', () => {
  it('reads `language:` by code or English name, keeps it as written and round-trips', () => {
    for (const [value, language] of [['de', 'de'], ['German', 'de'], ['GERMAN', 'de'], ['en', 'en']] as const) {
      const { definition, problems } = parseWorkspace(`---\nid: w\nname: W\nlanguage: ${value}\n---\n`, fallback);
      expect(problems).toEqual([]);
      expect(definition.language).toBe(language);
      expect(serializeWorkspace(definition)).toContain(`language: ${language}`);
      expect(parseWorkspace(serializeWorkspace(definition), fallback).definition).toEqual(definition);
    }
    expect(serializeWorkspace(parseWorkspace('---\nid: w\nname: W\n---\n', fallback).definition)).not.toContain('language');
  });

  it('a language it does not know is one problem, and English holds', () => {
    const { definition, problems } = parseWorkspace('---\nid: w\nname: W\nlanguage: klingon\n---\n', fallback);
    expect(definition.language).toBeUndefined();
    expect(problems).toEqual(['"language: klingon" is not a language this workspace can use (en or de); English applies.']);
  });

  it('a Settings choice: English (the default) and "" remove the key', () => {
    expect(projectLanguageKeyOf('de')).toBe('de');
    expect(projectLanguageKeyOf('en')).toBeUndefined();
    expect(projectLanguageKeyOf('')).toBeUndefined();
  });

  it('keeps every key it does not know through a save, after its own (a newer key survives this version)', () => {
    const text = "---\nid: w\nname: W\nlanguage: de\nconversation: en\nfuture:\n  a: 1 # kept\ncode: 010\nempty:\nquoted: 'x'\n---\nBody.\n";
    const { definition, problems } = parseWorkspace(text, fallback);
    expect(problems).toEqual([]);
    expect(definition.language).toBe('de');
    expect(definition.other).toEqual({ conversation: 'conversation: en', future: 'future:\n  a: 1 # kept', code: 'code: 010', empty: 'empty:', quoted: "quoted: 'x'" });
    const written = serializeWorkspace(definition);
    // As written, byte for byte: `010` is no `10`, an empty value no `null`, the quotes and the comment stay.
    expect(written).toContain("conversation: en\nfuture:\n  a: 1 # kept\ncode: 010\nempty:\nquoted: 'x'\n---\n");
    expect(written.indexOf('language: de')).toBeLessThan(written.indexOf('conversation: en'));
    expect(parseWorkspace(written, fallback).definition).toEqual(definition);
    // The legacy folder keys are read, never kept beside the `folders:` the writer puts back.
    expect(parseWorkspace('---\nid: w\nname: W\nrepositories:\n  r: C:/r\n---\n', fallback).definition.other).toBeUndefined();
  });

  it('the registered list carries it to the engine', () => {
    const raw = [{ id: 'w', name: 'W', language: 'de', sources: [{ name: 'W', kind: 'main', path: 'C:/w', vaultId: 'v' }] }];
    expect(parseRegisteredWorkspaces(raw)[0]?.language).toBe('de');
    expect(parseRegisteredWorkspaces([{ ...raw[0], language: 'fr' }])[0]?.language).toBeUndefined();
  });
});

describe('req-934: the conversation language', () => {
  it('reads the setting: as he writes unless it names English or German', () => {
    expect(readConversationLanguage(undefined)).toBe('auto');
    expect(readConversationLanguage('auto')).toBe('auto');
    expect(readConversationLanguage('de')).toBe('de');
    expect(readConversationLanguage('English')).toBe('en');
    expect(readConversationLanguage('fr')).toBe('auto');
    expect(projectLanguageOf(3)).toBeNull();
  });

  it('resolves through the workspace: the setting today; the project language from the key, English without one, none outside', () => {
    expect(conversationLanguageOf({ language: 'de' }, 'en')).toBe('en');
    expect(conversationLanguageOf(null, 'auto')).toBe('auto');
    expect(languagesOf({ language: 'de' }, 'en')).toEqual({ conversation: 'en', project: 'de' });
    expect(languagesOf(null, 'de')).toEqual({ conversation: 'de', project: null });
    expect(projectLanguageOfWorkspace({})).toBe('en');
  });
});
