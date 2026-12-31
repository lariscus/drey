import { afterEach, describe, expect, it } from 'vitest';
import type { VaultCallOptions } from '../../shared/vault-tools';
import { request, world } from './direct-write.fixture';

/** ADR-0225: after text from others a change that can be taken back is written, and what else a page could ask for is a question. */
const AFTER_WEB = { write: 'auto', foreign: () => ['example.org'] } as const satisfies Partial<VaultCallOptions>;
const PLAN = '# Tokyo\n\nDay 1: arrive.\n';

let close = (): void => undefined;
afterEach(() => close());

function opened(files: Record<string, string> = {}) {
  const w = world({ 'plan.md': PLAN, ...files });
  close = w.close;
  w.state.confirm = false;
  const edit = (path: string, options: VaultCallOptions, old_text = 'Day 1: arrive.', new_text = 'Day 1: Ueno.') => w.tools.call('vault_edit', { path, edits: [{ old_text, new_text }] }, options);
  const undo = async (path: string) => {
    const at = { vaultId: 'v', path };
    const steps = await w.steps.list(at);
    return w.steps.undo({ ...at, range: { first: steps[0]!.id, last: steps.at(-1)!.id } });
  };
  return { ...w, edit, undo };
}

describe('a note changed after a web page was read', () => {
  it.each(['confirm', 'auto'] as const)('is written at once with "%s", also where no tab shows it, and Undo gives the text before', async (write) => {
    const w = opened();
    expect((await w.edit('plan.md', request({ ...AFTER_WEB, write }))).isError).not.toBe(true);
    expect([w.asks, w.onDisk('plan.md')]).toEqual([[], PLAN.replace('arrive', 'Ueno')]);
    expect(await w.undo('plan.md')).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('plan.md')).toBe(PLAN);
  });

  it('that the same request made keeps the text he agreed to as its way back', async () => {
    const w = opened();
    w.state.confirm = true;
    const ask = request(AFTER_WEB);
    await w.tools.call('vault_write', { path: 'new.md', mode: 'create', content: PLAN }, ask);
    await w.edit('new.md', ask);
    expect(w.asks).toEqual(['new.md']);
    await w.undo('new.md');
    expect(w.onDisk('new.md')).toBe(PLAN);
  });
});

describe('after a web page is still asked', () => {
  it.each(['AGENTS.md', 'game/claude.md', 'CLAUDE.local.md', 'skills/trips/SKILL.md', 'forms/trip.md', 'Orders/plan.md', '.github/copilot-instructions.md'])('a change of %s, which acts later', async (path) => {
    const w = opened({ [path]: PLAN });
    expect((await w.edit(path, request(AFTER_WEB))).isError).toBe(true);
    expect([w.asks, w.onDisk(path)]).toEqual([[path], PLAN]);
    w.asks.length = 0;
    await w.edit(path, request({ write: 'auto' }));
    expect(w.asks).toEqual([]);
  });

  it('one that a link leads to', async () => {
    const w = opened();
    const { vault } = (w.tools as unknown as { deps: { vault: { realPath: (path: string) => Promise<string | null> } } }).deps;
    vault.realPath = async (path) => (path === 'plan.md' ? 'AGENTS.md' : path);
    await w.edit('plan.md', request(AFTER_WEB));
    expect([w.asks, w.onDisk('plan.md')]).toEqual([['plan.md'], PLAN]);
  });

  it('a new note, a file whose text before is not kept, a note under Read only, and a program from outside', async () => {
    const w = opened({ 'list.txt': PLAN });
    await w.tools.call('vault_write', { path: 'new.md', mode: 'create', content: PLAN }, request(AFTER_WEB));
    await w.edit('list.txt', request(AFTER_WEB));
    await w.edit('plan.md', request({ ...AFTER_WEB, write: 'off', files: [{ vaultId: 'v', path: 'plan.md' }] }));
    await w.edit('plan.md', { origin: 'mcp', ...AFTER_WEB });
    expect(w.asks).toEqual(['new.md', 'list.txt', 'plan.md', 'plan.md']);
    expect([w.onDisk('new.md'), w.onDisk('list.txt'), w.onDisk('plan.md')]).toEqual([undefined, PLAN, PLAN]);
  });
});
