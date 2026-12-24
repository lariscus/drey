import { describe, expect, it } from 'vitest';
import { TEMPLATE_LISTS_UNREAD, templateJudge, templateWriteAsks, type TemplateJudgeDeps } from './template-judge';
import { vaultAccessOf, type AccessWorkspace } from '../../../shared/vault-tools';
import type { ReadJudge } from './replay-access';

/**
 * ADR-0141 (review of the one read point, L2): the template tools' judge reads by real path at the read point (a link
 * into *Private* binds the conversation, a host refusal stands), and a write keeps the lists' write rule by name.
 */
const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/templates/deny': 'none', 'main/templates/diary': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };

function deps(over: Partial<TemplateJudgeDeps> & { told?: string[] } = {}): TemplateJudgeDeps & { asked: Array<[string, string | undefined, boolean]>; told: string[] } {
  const asked: Array<[string, string | undefined, boolean]> = [];
  const told = over.told ?? [];
  // `templates/link.md` is a link into a Private folder; `templates/deny/*` lies on Deny.
  const judgeRead: ReadJudge = async (path, opts) => {
    asked.push([path, opts.vaultId, opts.mayReadPrivate]);
    if (path.startsWith('templates/deny/')) return { closed: 'Error: its folder is on the Deny list.', private: false };
    return { closed: path === 'templates/link.md' && !opts.mayReadPrivate ? 'its folder is Private' : null, private: path === 'templates/link.md' };
  };
  return {
    judgeRead,
    access: async () => vaultAccessOf([WORKSPACE], true),
    active: async () => ({ id: 'v1', name: 'Home' }),
    mayReadPrivate: true,
    onPrivate: () => void told.push('private'),
    ...over,
    asked,
    told,
  };
}

describe('the template tools’ judge', () => {
  it('reads by real path: a link into Private binds for a flagged reader, and is refused to an unflagged one', async () => {
    const flagged = deps();
    expect(await templateJudge(flagged)('templates/link.md', true)).toBeNull();
    expect(flagged.told).toEqual(['private']);
    expect(flagged.asked).toEqual([['templates/link.md', 'v1', true]]);

    const unflagged = deps({ mayReadPrivate: false });
    expect(await templateJudge(unflagged)('templates/link.md', true)).toBe('Error: its folder is Private');
    expect(unflagged.told).toEqual([]);
  });

  it('a read the host refuses stands as the host said it; an ordinary template reads', async () => {
    const d = deps();
    expect(await templateJudge(d)('templates/deny/x.md', true)).toBe('Error: its folder is on the Deny list.');
    expect(await templateJudge(d)('templates/a.md', true)).toBeNull();
    expect(d.told).toEqual([]);
  });

  it('a write keeps the lists’ rule by name and never asks the read point; unreadable lists refuse it', async () => {
    const d = deps();
    expect(await templateJudge(d)('templates/deny/new.md', false)).toMatch(/^Error/);
    expect(await templateJudge(d)('templates/new.md', false)).toBeNull();
    expect(d.asked).toEqual([]);
    const broken = deps({ access: () => Promise.reject(new Error('unreadable')) });
    expect(await templateJudge(broken)('templates/new.md', false)).toBe(TEMPLATE_LISTS_UNREAD);
  });
});

describe('rule 3 for templates (templateWriteAsks)', () => {
  it('a bound conversation is asked outside Private, not inside it; an unbound one is never asked', async () => {
    expect(await templateWriteAsks(deps({ bound: () => true }), 'templates/memo.md')).toBe(true);
    expect(await templateWriteAsks(deps({ bound: () => true }), 'templates/diary/memo.md')).toBe(false);
    expect(await templateWriteAsks(deps({ bound: () => false }), 'templates/memo.md')).toBe(false);
    expect(await templateWriteAsks(deps(), 'templates/memo.md')).toBe(false);
  });
});

describe('rule 3 for templates, where the template really lands', () => {
  it('a template whose link leads into Private is not asked; one leading out of it is; an unknown landing is asked', async () => {
    const landing = async (path: string) => (path === 'templates/link.md' ? 'templates/diary/real.md' : path === 'templates/diary/out.md' ? 'templates/x.md' : path);
    expect(await templateWriteAsks(deps({ bound: () => true, landing }), 'templates/link.md')).toBe(false);
    expect(await templateWriteAsks(deps({ bound: () => true, landing }), 'templates/diary/out.md')).toBe(true);
    expect(await templateWriteAsks(deps({ bound: () => true, landing: () => Promise.reject(new Error('gone')) }), 'templates/diary/a.md')).toBe(true);
  });
});
