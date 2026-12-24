import { describe, expect, it } from 'vitest';
import {
  applyPiaChange,
  PIA_ACCESS_INITIAL,
  PIA_MAIN_SOURCE,
  compactPiaAccess,
  isPiaAccessInitial,
  piaAccessKey,
  piaAccessOf,
  piaFolderPath,
  piaFolderRules,
  piaSourceRule,
  readPiaAccess,
  withPiaDefault,
  withPiaFolder,
  withPiaSource,
  type PiaAccess,
} from './pia-access';

const removed = (pia: PiaAccess, list: 'sources' | 'folders', key: string): PiaAccess => applyPiaChange(pia, { op: 'remove', list, key });

describe('piaFolderPath (req-814)', () => {
  it('writes a folder inside a source as a rule names it: forward slashes, no dot part, no trailing dot or space', () => {
    expect(piaFolderPath('journal/Finance')).toBe('journal/Finance');
    expect(piaFolderPath('journal\\finance\\tax')).toBe('journal/finance/tax');
    expect(piaFolderPath('/journal//./')).toBe('journal');
    expect(piaFolderPath('journal./finance ')).toBe('journal/finance');
  });

  it('resolves . and .., and is \'\' only for a folder that leaves its source', () => {
    expect(piaFolderPath('journal/../private')).toBe('private');
    expect(piaFolderPath('./journal/./x')).toBe('journal/x');
    expect(piaFolderPath('../private')).toBe('');
    expect(piaFolderPath('journal/../../private')).toBe('');
    expect(piaFolderPath('')).toBe('');
    expect(piaFolderPath('/')).toBe('');
  });
});

describe('readPiaAccess (req-814)', () => {
  it('reads the default, a rule per source and a rule on a folder inside one', () => {
    const problems: string[] = [];
    const { pia } = readPiaAccess(
      {
        default: 'open',
        sources: { main: 'open', drey: 'none' },
        folders: { 'main/journal': 'ask', 'drey/private': 'none' },
      },
      problems,
    );
    expect(problems).toEqual([]);
    expect(pia).toEqual({ default: 'open', sources: { main: 'open', drey: 'none' }, folders: { 'main/journal': 'ask', 'drey/private': 'none' } });
  });

  it("a file without `pia:` has none, and a right that is the initial one is none: every folder on request (the owner's decision 1)", () => {
    const problems: string[] = [];
    expect(readPiaAccess(undefined, problems)).toEqual({});
    expect(readPiaAccess({ default: 'ask', sources: {}, folders: {} }, problems)).toEqual({});
    expect(readPiaAccess({}, problems)).toEqual({});
    expect(problems).toEqual([]);
    expect(piaAccessOf(undefined, 'main', 'concepts/nuts.md')).toBe('ask');
  });

  it('fails closed: any other shape leaves every folder on request, with a sentence', () => {
    const problems: string[] = [];
    expect(readPiaAccess(['main: open'], problems)).toEqual({});
    expect(readPiaAccess('open', problems)).toEqual({});
    expect(readPiaAccess(true, problems)).toEqual({});
    expect(problems).toHaveLength(3);
    expect(problems[0]).toContain('no model reads this workspace until it is fixed');
  });

  it('reads a default that is not one of the three as on request, and leaves a rule out that is not one', () => {
    const problems: string[] = [];
    const { pia } = readPiaAccess({ default: 'yes', sources: { main: 'read', drey: 'open' }, folders: { 'main/x': 1, 'main/y': 'none' } }, problems);
    expect(pia).toEqual({ default: 'ask', sources: { drey: 'open' }, folders: { 'main/y': 'none' } });
    expect(problems).toEqual([
      '"pia.default: yes" is not open, ask, none or private; no model reads this workspace until it is fixed.',
      '"pia.sources: main" is not open, ask, none or private; the rule is left out.',
      '"pia.folders: main/x" is not open, ask, none or private; the rule is left out.',
    ]);
  });

  it('a rule needs what it names: a source without a slash, a folder rule with a source and a folder', () => {
    const problems: string[] = [];
    const { pia } = readPiaAccess({ sources: { 'a/b': 'open', ' ': 'open', main: 'none' }, folders: { main: 'open', 'main/': 'open', 'main/../x': 'open', '/x': 'open', 'main/z': 'open' } }, problems);
    expect(pia).toEqual({ default: 'ask', sources: { main: 'none' }, folders: { 'main/z': 'open' } });
    // The sentences in the order of the file's keys, whatever that collation is.
    expect(problems.sort()).toEqual(
      [
        '"pia.sources: a/b" names no source; the rule is left out.',
        '"pia.sources:  " names no source; the rule is left out.',
        '"pia.folders: main" names no folder inside a source; the rule is left out.',
        '"pia.folders: main/" names no folder inside a source; the rule is left out.',
        '"pia.folders: main/../x" names no folder inside a source; the rule is left out.',
        '"pia.folders: /x" names no folder inside a source; the rule is left out.',
      ].sort(),
    );
  });

  it('a map that is not a map loses its rules, and nothing else', () => {
    const problems: string[] = [];
    expect(readPiaAccess({ default: 'none', sources: ['main'], folders: 'x' }, problems)).toEqual({ pia: { default: 'none' } });
    expect(problems).toEqual(['"pia.sources" is not a map of names; its rules are left out.', '"pia.folders" is not a map of names; its rules are left out.']);
  });

  it('reads back what piaAccessKey writes', () => {
    const pia = { default: 'none' as const, sources: { drey: 'open' as const, [PIA_MAIN_SOURCE]: 'open' as const }, folders: { 'main/journal': 'ask' as const } };
    const problems: string[] = [];
    expect(readPiaAccess(piaAccessKey(pia), problems).pia).toEqual(pia);
    expect(problems).toEqual([]);
  });
});

describe('piaAccessKey (req-814)', () => {
  it('writes nothing for the initial right, the default only when it is not on request, the maps sorted', () => {
    expect(piaAccessKey(undefined)).toEqual({});
    expect(piaAccessKey(PIA_ACCESS_INITIAL)).toEqual({});
    expect(piaAccessKey({ default: 'ask', sources: { drey: 'open', main: 'open' }, folders: { 'main/b': 'none', 'main/a': 'none' } })).toEqual({
      sources: { drey: 'open', main: 'open' },
      folders: { 'main/a': 'none', 'main/b': 'none' },
    });
    expect(piaAccessKey({ default: 'open' })).toEqual({ default: 'open' });
  });
});

describe('piaAccessOf (req-814): the right that counts', () => {
  const pia = {
    default: 'open' as const,
    sources: { main: 'open' as const, 'Specs archive': 'ask' as const, drey: 'open' as const },
    folders: { 'main/journal': 'ask' as const, 'main/journal/finance': 'none' as const, 'main/concepts': 'open' as const, 'drey/private': 'none' as const },
  };

  it('takes the rule on the deepest folder of the path', () => {
    expect(piaAccessOf(pia, 'main', 'journal/finance/tax-2025.md')).toBe('none');
    expect(piaAccessOf(pia, 'main', 'journal/notes.md')).toBe('ask');
    expect(piaAccessOf(pia, 'main', 'journal/finance')).toBe('none');
    expect(piaAccessOf(pia, 'main', 'concepts/nuts.md')).toBe('open');
    expect(piaAccessOf(pia, 'main', 'daily/2026-12-10.md')).toBe('open');
  });

  it("then the source's rule, then the default", () => {
    expect(piaAccessOf(pia, 'Specs archive', 'specs/drey.md')).toBe('ask');
    expect(piaAccessOf(pia, 'drey', 'src/app.ts')).toBe('open');
    expect(piaAccessOf(pia, 'lariscus', 'README.md')).toBe('open');
    expect(piaAccessOf({ default: 'none' }, 'main', 'x.md')).toBe('none');
    expect(piaAccessOf(PIA_ACCESS_INITIAL, 'main', 'x.md')).toBe('ask');
  });

  it('is not fooled by the case, the separators, or a trailing dot or space on a name', () => {
    expect(piaAccessOf(pia, 'main', 'Journal/Finance./Tax-2025.md')).toBe('none');
    expect(piaAccessOf(pia, 'main', 'journal\\finance\\tax-2025.md')).toBe('none');
    expect(piaAccessOf(pia, 'MAIN', 'JOURNAL/x.md')).toBe('ask');
    expect(piaAccessOf(pia, 'specs archive', 'x.md')).toBe('ask');
  });

  it("a rule in another case than the path's counts too", () => {
    expect(piaAccessOf({ default: 'ask', folders: { 'main/Private': 'none' } }, 'main', 'private/a.md')).toBe('none');
    expect(piaAccessOf({ default: 'ask', sources: { Drey: 'none' } }, 'drey', 'a.md')).toBe('none');
  });

  it('is not fooled by a path that climbs out of a closed folder and back in', () => {
    expect(piaAccessOf(pia, 'main', 'journal/finance/../finance/tax-2025.md')).toBe('none');
    expect(piaAccessOf(pia, 'main', 'concepts/../../journal/finance/x.md')).toBe('none');
  });

  it('a path that leaves its source is closed, whatever the rules say', () => {
    expect(piaAccessOf(pia, 'main', '../drey/x/a.md')).toBe('none');
    expect(piaAccessOf(PIA_ACCESS_INITIAL, 'main', '..')).toBe('none');
    expect(piaAccessOf(pia, 'main', '')).toBe('open');
  });
});

/** Every right that is not the initial one carries its default, on request or not. */
describe('the right edited (req-814)', () => {
  const ask = { default: 'ask' as const };

  it('sets the default and a rule on a source, and drops what is not one', () => {
    expect(withPiaDefault(PIA_ACCESS_INITIAL, 'none')).toEqual({ default: 'none' });
    expect(withPiaSource(PIA_ACCESS_INITIAL, 'main', 'open')).toEqual({ ...ask, sources: { main: 'open' } });
    expect(compactPiaAccess({ default: 'no' as never, sources: { main: 'maybe' as never } })).toBe(PIA_ACCESS_INITIAL);
  });

  it('sets a rule on a folder inside a source, and writes it again in another case in place of the old one', () => {
    expect(withPiaFolder(PIA_ACCESS_INITIAL, 'main', 'journal\\finance', 'none')).toEqual({ ...ask, folders: { 'main/journal/finance': 'none' } });
    expect(withPiaFolder({ ...ask, folders: { 'main/Journal': 'ask' } }, 'main', 'journal', 'none')).toEqual({ ...ask, folders: { 'main/journal': 'none' } });
    expect(withPiaFolder(PIA_ACCESS_INITIAL, 'main', '../x', 'none')).toBe(PIA_ACCESS_INITIAL);
    expect(withPiaFolder(PIA_ACCESS_INITIAL, 'main', '', 'none')).toBe(PIA_ACCESS_INITIAL);
  });

  it('removes a rule on a single folder, and the right when nothing is left', () => {
    expect(removed({ ...ask, folders: { 'main/a': 'none', 'main/b': 'none' } }, 'folders', 'main/a')).toEqual({ ...ask, folders: { 'main/b': 'none' } });
    expect(removed({ ...ask, folders: { 'main/a': 'none' } }, 'folders', 'main/a')).toBe(PIA_ACCESS_INITIAL);
    expect(removed(PIA_ACCESS_INITIAL, 'folders', 'main/a')).toBe(PIA_ACCESS_INITIAL);
  });

  it('req-820: removes the rule on a source — *Remove* on a list row that is a source — and leaves the rest', () => {
    const right: PiaAccess = { ...ask, sources: { main: 'open', drey: 'none' }, folders: { 'main/journal': 'none' } };
    expect(removed(right, 'sources', 'main')).toEqual({ ...ask, sources: { drey: 'none' }, folders: { 'main/journal': 'none' } });
    expect(removed({ ...ask, sources: { main: 'open' } }, 'sources', 'main')).toBe(PIA_ACCESS_INITIAL);
    expect(removed(PIA_ACCESS_INITIAL, 'sources', 'main')).toBe(PIA_ACCESS_INITIAL);
    expect(removed({ ...ask, folders: { 'main/a': 'none' } }, 'sources', 'main')).toEqual({ ...ask, folders: { 'main/a': 'none' } });
  });

  it('req-820: a source on a list is its root — the source’s rule counts for the folder itself and everything in it', () => {
    const released: PiaAccess = { ...ask, sources: { main: 'open' }, folders: { 'main/finance': 'none' } };
    expect(piaAccessOf(released, 'main', '')).toBe('open');
    expect(piaAccessOf(released, 'main', 'journal')).toBe('open');
    expect(piaAccessOf(released, 'main', 'finance')).toBe('none');
    expect(piaAccessOf(released, 'drey', 'src')).toBe('ask');
  });

  it('req-820: the rule on a source is found as the gate finds it — whatever its case, under the key the file uses; nothing without a rule', () => {
    const right: PiaAccess = { ...ask, sources: { MAIN: 'open', drey: 'none' }, folders: { 'main/journal': 'ask' } };
    expect(piaSourceRule(right, 'main')).toEqual({ key: 'MAIN', state: 'open' });
    expect(piaSourceRule(right, 'drey')).toEqual({ key: 'drey', state: 'none' });
    expect(piaSourceRule(right, 'lariscus')).toBeUndefined();
    expect(piaSourceRule({ ...ask, folders: { 'main/journal': 'ask' } }, 'main')).toBeUndefined();
    expect(piaSourceRule(PIA_ACCESS_INITIAL, 'main')).toBeUndefined();
    expect(piaSourceRule(undefined, 'main')).toBeUndefined();
    // A rule under `folders:` that names no folder is not a source's rule: the reader leaves it out.
    expect(piaSourceRule({ ...ask, folders: { main: 'open' } }, 'main')).toBeUndefined();
  });

  it('lists the rules on single folders by key, with their source and folder', () => {
    expect(piaFolderRules({ ...ask, folders: { 'drey/z': 'none', 'main/journal': 'ask' } })).toEqual([
      { key: 'drey/z', source: 'drey', folder: 'z', state: 'none' },
      { key: 'main/journal', source: 'main', folder: 'journal', state: 'ask' },
    ]);
    expect(piaFolderRules(undefined)).toEqual([]);
  });

  it('knows the initial right', () => {
    expect(isPiaAccessInitial(undefined)).toBe(true);
    expect(isPiaAccessInitial(PIA_ACCESS_INITIAL)).toBe(true);
    expect(isPiaAccessInitial({ default: 'ask', sources: {} })).toBe(true);
    expect(isPiaAccessInitial({ default: 'open' })).toBe(false);
    expect(isPiaAccessInitial({ default: 'ask', folders: { 'main/a': 'none' } })).toBe(false);
  });
});

describe('Local only, the fourth state (req-819)', () => {
  it('reads and writes `local` on a source and on a folder like the other states, and the rule counts as it is', () => {
    const pia: PiaAccess = { default: 'ask', sources: { drey: 'local' }, folders: { 'main/journal': 'local' } };
    const problems: string[] = [];
    expect(readPiaAccess(piaAccessKey(pia), problems).pia).toEqual(pia);
    expect(problems).toEqual([]);
    expect(piaAccessOf(pia, PIA_MAIN_SOURCE, 'journal/2026')).toBe('local');
    expect(withPiaFolder(PIA_ACCESS_INITIAL, PIA_MAIN_SOURCE, 'private', 'local').folders).toEqual({ 'main/private': 'local' });
  });

  it('req-1007: the file holds `private`; a file written before it with `local` reads the same and is written back as `private`', () => {
    const stored = { default: 'local', sources: { drey: 'local' }, folders: { 'main/journal': 'local', 'main/notes': 'private' } };
    const problems: string[] = [];
    const read = readPiaAccess(stored, problems).pia;
    expect(problems).toEqual([]);
    expect(read).toEqual({ default: 'local', sources: { drey: 'local' }, folders: { 'main/journal': 'local', 'main/notes': 'local' } });
    expect(piaAccessKey(read)).toEqual({ default: 'private', sources: { drey: 'private' }, folders: { 'main/journal': 'private', 'main/notes': 'private' } });
    expect(JSON.stringify(piaAccessKey(read))).not.toContain('local');
  });

  it('fails closed on a state it does not know: the rule is left out with its sentence', () => {
    const problems: string[] = [];
    expect(readPiaAccess({ folders: { 'main/journal': 'locally' } }, problems).pia).toBeUndefined();
    expect(problems).toEqual(['"pia.folders: main/journal" is not open, ask, none or private; the rule is left out.']);
  });
});
