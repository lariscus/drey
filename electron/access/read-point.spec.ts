import { describe, expect, it } from 'vitest';
import { decideAccess, neverReadBy, type FolderWorkspace } from '../../shared/vault-tools';
import { ReadPoint } from './read-point';
import { ROUTE_CHANGED, type ConnectionView } from './request-route';

/**
 * The one read point of the main process (ADR-0141): the reader comes from the running request — the
 * connection's flag with the model the request picked — and the two rules decide every door.
 */
const WORKSPACE: FolderWorkspace = {
  id: 'n',
  name: 'Notes',
  active: true,
  pia: { default: 'open', folders: { 'main/private': 'local', 'main/closed': 'none', 'main/asked': 'ask' } },
  sources: [{ name: 'Notes', kind: 'main', vaultId: 'notes' }],
};

function point(connection: ConnectionView): ReadPoint {
  return new ReadPoint({
    workspaces: () => [WORKSPACE],
    repositories: { isEnabled: () => false, state: () => { throw new Error('unused'); } },
    connection: () => connection,
  });
}

describe('ReadPoint', () => {
  it('takes the reader from the request: the connection’s flag with the model the request picked', () => {
    const trusted = point({ mayReadPrivate: true, model: 'qwen3' });
    expect(trusted.readsPrivate()).toBe(true);
    expect(trusted.readsPrivate('gpt-oss:120b-cloud')).toBe(false);
    expect(trusted.readsPrivate('  ')).toBe(true);
    expect(point({ mayReadPrivate: false, model: 'qwen3' }).readsPrivate('qwen3')).toBe(false);
    expect(point({}).readsPrivate()).toBe(false);
  });

  it('rule 1: Private is open only to a reader with the flag; rule 2: Deny to nobody', () => {
    const p = point({ mayReadPrivate: true, model: 'qwen3' });
    expect(decideAccess(p.access(true), 'notes', 'private/x.md')).toBe('open');
    expect(decideAccess(p.access(false), 'notes', 'private/x.md')).toBe('local');
    expect(decideAccess(p.access(true), 'notes', 'closed/x.md')).toBe('none');
    expect(decideAccess(p.access(false), 'notes', 'closed/x.md')).toBe('none');
  });

  it('a program on Drey’s MCP server is a reader without the flag, with the read deny list', () => {
    const options = point({ mayReadPrivate: true, model: 'qwen3' }).mcpCallOptions();
    expect(options.denyList).toBe(true);
    expect(decideAccess(options.access, 'notes', 'private/x.md')).toBe('local');
    expect(decideAccess(options.access, 'notes', 'open/x.md')).toBe('open');
  });

  it('carries the Never read list of every workspace that holds a folder, and closes one whose list cannot be read', () => {
    const shared = { name: 'shared', kind: 'folder', vaultId: 'shared' };
    const listed: FolderWorkspace[] = [
      { ...WORKSPACE, deny: ['*.sql'], sources: [...WORKSPACE.sources, shared] },
      { id: 'other', name: 'Other', active: false, deny: ['data/'], sources: [{ name: 'Other', kind: 'main', vaultId: 'other' }, shared] },
      { id: 'broken', name: 'Broken', active: false, denyUnreadable: true, sources: [{ name: 'Broken', kind: 'main', vaultId: 'broken' }] },
    ];
    const p = new ReadPoint({ workspaces: () => listed, repositories: { isEnabled: () => false, state: () => { throw new Error('unused'); } }, connection: () => ({}) });
    const access = p.mcpCallOptions().access!;
    expect(neverReadBy(access, 'notes', 'x/dump.sql')).toBe(true);
    expect(neverReadBy(access, 'notes', 'data/x.md')).toBe(false);
    expect(neverReadBy(access, 'shared', 'x/dump.sql')).toBe(true);
    expect(neverReadBy(access, 'shared', 'data/x.md')).toBe(true);
    expect(decideAccess(access, 'broken', 'x.md')).toBe('none');
  });

  it('M3: a request keeps the reader it started with and is refused once Settings would route it elsewhere', () => {
    const settings: { -readonly [K in keyof ConnectionView]: ConnectionView[K] } = { provider: 'openai-compat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen3', mayReadPrivate: true };
    const p = point(settings);
    const route = p.route();
    expect(route.readsPrivate).toBe(true);
    expect(() => route.check()).not.toThrow();
    for (const change of [{ provider: 'anthropic' }, { baseUrl: 'https://api.example.com' }, { model: 'other' }, { mayReadPrivate: false }]) {
      const saved = { ...settings };
      Object.assign(settings, change);
      expect(() => route.check()).toThrow(ROUTE_CHANGED);
      Object.assign(settings, saved);
      expect(() => route.check()).not.toThrow();
    }
  });

  it('M3: a request on a model of its own is not moved by a change of the Settings model; a cloud pick has no flag', () => {
    const settings = { provider: 'openai-compat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'qwen3', mayReadPrivate: true };
    const p = point(settings);
    const picked = p.route('llama3');
    settings.model = 'other';
    expect(() => picked.check()).not.toThrow();
    expect(p.route('gpt-oss:120b-cloud').readsPrivate).toBe(false);
  });

  it('names the folders of every workspace that are closed to an agent, and to the owner\'s device', () => {
    const placed: FolderWorkspace = { ...WORKSPACE, sources: [{ ...WORKSPACE.sources[0]!, path: 'C:/notes' }] };
    const p = new ReadPoint({ workspaces: () => [placed], repositories: { isEnabled: () => false, state: () => { throw new Error('unused'); } }, connection: () => ({}) });
    expect(p.folders('agent').closed.map(({ folder }) => folder)).toEqual(expect.arrayContaining(['private', 'closed']));
    expect(p.folders('owner').closed.map(({ folder }) => folder)).toEqual(['closed']);
  });
});
