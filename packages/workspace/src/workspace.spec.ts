import { describe, expect, it } from 'vitest';
import { mintWorkspaceId, parseRegisteredWorkspaces, parseWorkspace, resolveSourcePath, serializeWorkspace, writeSourcePath } from './index';
import { ruledWorkspacesOrFail } from './registered';

const FILE = [
  '---',
  'id: drey',
  'name: Drey',
  'icon: "🦉"',
  'color: "#8ECBEF"',
  'repositories:',
  '  drey:',
  '    path: ../../projects/Drey',
  '    url: https://github.com/example/notes.git',
  '    branch: desktop-integration',
  '  lariscus: E:/projects/lariscus',
  'references:',
  '  Specs archive: //nas/archive/specs',
  'docs: drey:docs/concepts',
  '---',
  'A local note app and its Crew.',
  '',
].join('\n');

describe('parseWorkspace', () => {
  it('reads every key and the purpose', () => {
    const { definition, problems } = parseWorkspace(FILE.replace('docs: drey:', 'docs: main:'), { id: 'x', name: 'X' });
    expect(problems).toEqual([]);
    expect(definition).toEqual({
      id: 'drey',
      name: 'Drey',
      icon: '🦉',
      color: '#8ecbef',
      folders: [
        { name: 'drey', path: '../../projects/Drey', url: 'https://github.com/example/notes.git', branch: 'desktop-integration' },
        { name: 'lariscus', path: 'E:/projects/lariscus' },
        { name: 'Specs archive', path: '//nas/archive/specs', readOnly: true },
      ],
      docs: { source: 'main', folder: 'docs/concepts' },
      purpose: 'A local note app and its Crew.',
    });
  });

  it('takes no document folder no agent may write, and says why', () => {
    const read = (docs: string, more = ''): { docs?: unknown; problems: readonly string[] } => {
      const { definition, problems } = parseWorkspace(`---\ndocs: ${JSON.stringify(docs)}\n${more}---\n`, { id: 'x', name: 'X' });
      return { ...(definition.docs === undefined ? {} : { docs: definition.docs }), problems };
    };
    for (const docs of ['main:tickets', 'main:Tickets/plans', 'main:chats', 'main:.drey/docs', 'main:docs/.hidden', 'main:../out', 'main:C:/docs', '.obsidian']) {
      expect(read(docs), docs).toEqual({ problems: [expect.stringContaining(`"docs: ${docs}"`)] });
    }
    expect(read('main:AI Chats/plans', 'chats: AI Chats\n').docs).toBeUndefined();
    expect(read('main:./docs//concepts/')).toEqual({ docs: { source: 'main', folder: 'docs/concepts' }, problems: [] });
  });

  it('keeps a document folder in another folder than the main one, and says that nothing is written there', () => {
    const { definition, problems } = parseWorkspace('---\ndocs: drey:docs\n---\n', { id: 'x', name: 'X' });
    expect(definition.docs).toEqual({ source: 'drey', folder: 'docs' });
    expect(problems).toEqual([expect.stringContaining('main folder')]);
  });

  it('falls back to the known id and name and reports what failed', () => {
    const { definition, problems } = parseWorkspace('---\nid: Not An Id\ncolor: blue\nrepositories: [a]\n---\n', {
      id: 'private',
      name: 'Private',
    });
    expect(definition.id).toBe('private');
    expect(definition.name).toBe('Private');
    expect(definition.color).toBe('');
    expect(definition.folders).toEqual([]);
    expect(problems).toHaveLength(3);
  });

  it('opens a file that is not YAML with its main folder only', () => {
    const { definition, problems } = parseWorkspace('---\n: : :\n---\nbody', { id: 'a', name: 'A' });
    expect(definition.folders).toEqual([]);
    expect(problems[0]).toContain('not valid YAML');
  });
});

describe('serializeWorkspace', () => {
  it('round-trips a portable definition with parseWorkspace', () => {
    const portable = {
      id: 'lariscus',
      name: 'Lariscus',
      icon: '🐿️',
      color: '#93c47f',
      folders: [
        { name: 'lariscus', url: 'https://dev.azure.com/org/p/_git/lariscus', branch: 'main' },
        { name: 'docs', url: 'https://github.com/org/docs.git', path: '../docs' },
        { name: 'Wiki export', readOnly: true as const },
      ],
      docs: { source: 'lariscus', folder: 'docs/concepts' },
      purpose: 'Planning and tickets.',
    };
    expect(parseWorkspace(serializeWorkspace(portable), { id: 'x', name: 'X' }).definition).toEqual(portable);
  });

  it('never writes an absolute path (req-508): the device keeps it', () => {
    const { definition } = parseWorkspace(FILE, { id: 'x', name: 'X' });
    const text = serializeWorkspace(definition);
    expect(text).not.toContain('E:/projects/lariscus');
    expect(text).not.toContain('//nas');
    expect(text).toContain('path: ../../projects/Drey');
    expect(parseWorkspace(text, { id: 'x', name: 'X' }).definition.folders.filter((f) => f.readOnly === true)).toEqual([{ name: 'Specs archive', readOnly: true }]);
  });

  it('still reads the older repositories: and references: keys as writable and read-only folders (req-703)', () => {
    const text = '---\nid: a\nrepositories:\n  r:\n    url: https://x/r.git\nreferences:\n  Wiki: {}\n---\n';
    const { definition, problems } = parseWorkspace(text, { id: 'a', name: 'A' });
    expect(problems).toEqual([]);
    expect(definition.folders).toEqual([{ name: 'r', url: 'https://x/r.git' }, { name: 'Wiki', readOnly: true }]);
  });

  it("writes Pia's access under its one key, after deny:, and round-trips it (req-814)", () => {
    const pia = { default: 'open' as const, sources: { main: 'open' as const, drey: 'none' as const }, folders: { 'main/journal': 'ask' as const } };
    const text = serializeWorkspace({ id: 'drey', name: 'Drey', color: '', icon: '', folders: [], deny: ['*.sql'], pia, purpose: '' });
    // The maps are written by key: drey before main.
    expect(text).toMatch(/deny:\n\s+- ["']?\*\.sql["']?\npia:\n\s+default: open\n\s+sources:\n\s+drey: none\n\s+main: open\n\s+folders:\n\s+main\/journal: ask\n---/);
    // The right's own keys never stand beside `id:` — a `folders:` there would be the workspace's folders.
    const front = text.split('\n---')[0]!;
    expect(front).not.toMatch(/^folders:/m);
    expect(front).not.toMatch(/^sources:/m);
    expect(front).not.toMatch(/^default:/m);
    const { definition, problems } = parseWorkspace(text, { id: 'x', name: 'X' });
    expect(problems).toEqual([]);
    expect(definition.pia).toEqual(pia);
    expect(definition.deny).toEqual(['*.sql']);
    expect(serializeWorkspace({ ...definition, pia: undefined })).not.toContain('pia:');
  });

  it('reads folders: with a readonly switch and writes it back as folders: only (req-703)', () => {
    const text = '---\nid: a\nfolders:\n  code:\n    url: https://x/c.git\n  specs:\n    path: ../specs\n    readonly: true\n---\n';
    const { definition, problems } = parseWorkspace(text, { id: 'a', name: 'A' });
    expect(problems).toEqual([]);
    expect(definition.folders).toEqual([{ name: 'code', url: 'https://x/c.git' }, { name: 'specs', path: '../specs', readOnly: true }]);
    const written = serializeWorkspace(definition);
    expect(written).toContain('folders:');
    expect(written).toContain('readonly: true');
    expect(written).not.toMatch(/repositories:|references:/);
    expect(parseWorkspace(written, { id: 'x', name: 'X' }).definition).toEqual(definition);
  });

  it('keeps the first entry of a name that two keys both hold', () => {
    const text = '---\nid: a\nfolders:\n  x: {}\nreferences:\n  x: {}\n---\n';
    expect(parseWorkspace(text, { id: 'a', name: 'A' }).definition.folders).toEqual([{ name: 'x' }]);
  });

  it('leaves empty keys out', () => {
    const text = serializeWorkspace({ id: 'p', name: 'Private', icon: '', color: '', folders: [], purpose: '' });
    expect(text).toBe('---\nid: p\nname: Private\n---\n');
  });
});

describe('mintWorkspaceId', () => {
  it('slugs the name and avoids taken ids', () => {
    expect(mintWorkspaceId('Drey notes', new Set())).toBe('drey-notes');
    expect(mintWorkspaceId('Drey', new Set(['drey']))).toBe('drey-2');
    expect(mintWorkspaceId('Ärger & Ö', new Set())).toBe('arger-o');
    expect(mintWorkspaceId('###', new Set())).toBe('workspace');
  });
});

describe('source paths', () => {
  it('resolves relative paths against the main folder', () => {
    expect(resolveSourcePath('E:\\Notes\\Drey', '../../projects/Drey')).toBe('E:/projects/Drey');
    expect(resolveSourcePath('E:/Notes/Drey', 'D:\\src\\x\\')).toBe('D:/src/x');
    expect(resolveSourcePath('/home/a/notes', '../code')).toBe('/home/a/code');
    expect(resolveSourcePath('E:/Notes', '//nas/share/x')).toBe('//nas/share/x');
    expect(resolveSourcePath('E:/Notes', '../../..')).toBe('E:/');
  });

  it('writes a nearby folder relative, a far one absolute', () => {
    expect(writeSourcePath('E:/Notes/Drey', 'E:/projects/Drey')).toBe('../../projects/Drey');
    expect(writeSourcePath('E:/Notes/Drey', 'D:/src/x')).toBe('D:/src/x');
    expect(writeSourcePath('E:/a/b/c/d', 'E:/x')).toBe('E:/x');
  });
});

describe('parseRegisteredWorkspaces', () => {
  it('keeps well-formed workspaces whose first folder is the main folder', () => {
    const raw = [
      { id: 'drey', name: 'Drey', color: '#8ecbef', purpose: 'p', active: true, docs: { source: 'main', folder: 'c' }, sources: [{ name: 'Drey', kind: 'main', path: 'E:/n', vaultId: 'v1' }] },
      { id: 'bad', sources: [{ name: 'x', kind: 'repository', path: 'E:/r', vaultId: 'v2' }] },
      'junk',
    ];
    const parsed = parseRegisteredWorkspaces(raw);
    expect(parsed.map((w) => w.id)).toEqual(['drey']);
    expect(parsed[0]).toMatchObject({ active: true, docs: { source: 'main', folder: 'c' }, sources: [{ exists: true }] });
    expect(parseRegisteredWorkspaces(undefined)).toEqual([]);
  });

  it('carries the right of Pia’s access to the engine (req-817), and none when the key holds none', () => {
    const main = [{ name: 'Drey', kind: 'main', path: 'E:/n', vaultId: 'v1' }];
    const [withRight, without] = ruledWorkspacesOrFail([
      { id: 'a', sources: main, pia: { default: 'ask', sources: { Drey: 'open' }, folders: { 'Drey/private': 'none' } } },
      { id: 'b', sources: main },
    ]);
    expect(withRight?.pia).toMatchObject({ default: 'ask', sources: { Drey: 'open' }, folders: { 'Drey/private': 'none' } });
    expect(without).not.toHaveProperty('pia');
  });

  it('carries the deny list to the engine (D-262): text entries only, none when the key holds none', () => {
    const main = [{ name: 'Drey', kind: 'main', path: 'E:/n', vaultId: 'v1' }];
    const [withList, without, junk] = ruledWorkspacesOrFail([
      { id: 'a', sources: main, deny: ['private-*.md', 'drafts/'] },
      { id: 'b', sources: main },
      { id: 'c', sources: main, deny: [3, '', null] },
    ]);
    expect(withList?.deny).toEqual(['private-*.md', 'drafts/']);
    expect(without).not.toHaveProperty('deny');
    expect(junk).not.toHaveProperty('deny');
  });
});

describe('a CRLF workspace definition (req-50)', () => {
  const crlf = (text: string): string => text.replace(/\n/g, '\r\n');
  const TEXT = '---\nid: drey\nname: Drey\n---\nThe work.\nSecond line.\n';

  it('parses like its LF twin, the purpose included', () => {
    const fallback = { id: 'x', name: 'X' };
    expect(parseWorkspace(crlf(TEXT), fallback)).toEqual(parseWorkspace(TEXT, fallback));
    expect(parseWorkspace(crlf(TEXT), fallback).definition.purpose).toBe('The work.\nSecond line.');
  });

  it('serializes with the ending of the file it replaces; LF by default', () => {
    const { definition } = parseWorkspace(crlf(TEXT), { id: 'x', name: 'X' });
    expect(serializeWorkspace(definition)).toBe(TEXT);
    expect(serializeWorkspace(definition, '\r\n')).toBe(crlf(TEXT));
  });
});
