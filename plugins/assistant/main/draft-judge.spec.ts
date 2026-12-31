import { describe, expect, it } from 'vitest';
import { vaultAccessOf, type AccessWorkspace } from '../../../shared/vault-tools';
import { draftJudging, LISTS_UNREAD, type DraftJudgeDeps } from './draft-judge';

const WORKSPACE: AccessWorkspace = { active: true, pia: { default: 'open', folders: { 'main/prompts/deny': 'none', 'main/prompts/diary': 'local' } }, sources: [{ name: 'Home', kind: 'main', vaultId: 'v1' }] };
const LINKS: Readonly<Record<string, string>> = { 'prompts/link.md': 'prompts/diary/real.md', 'prompts/diary/out.md': 'prompts/x.md' };

const judging = (over: Partial<DraftJudgeDeps> = {}) =>
  draftJudging({ access: async () => vaultAccessOf([WORKSPACE], true), vault: async () => ({ id: 'v1', name: 'Home' }), bound: () => true, landing: async (path) => LINKS[path] ?? path, ...over });

describe('the draft of a skill', () => {
  it('is refused in a denied folder, and while the lists cannot be read', async () => {
    expect(await judging().judge('prompts/deny/new.md')).toMatch(/^Error/);
    expect(await judging().judge('prompts/new.md')).toBeNull();
    expect(await judging({ access: () => Promise.reject(new Error('unreadable')) }).judge('prompts/new.md')).toBe(LISTS_UNREAD);
  });

  it('after a private note is asked where it lands outside Private or where nobody can tell', async () => {
    const paths = ['prompts/memo.md', 'prompts/diary/memo.md', 'prompts/link.md', 'prompts/diary/out.md'];
    expect(await Promise.all(paths.map((path) => judging().asks(path)))).toEqual([true, false, false, true]);
    expect(await judging({ landing: () => Promise.reject(new Error('gone')) }).asks('prompts/diary/a.md')).toBe(true);
    expect(await judging({ bound: () => false }).asks('prompts/memo.md')).toBe(false);
  });
});
