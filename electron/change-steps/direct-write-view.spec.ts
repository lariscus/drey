import { afterEach, describe, expect, it } from 'vitest';
import { MrsfSidecar, placesOf } from '../../shared/review';
import { request, said, world } from './direct-write.fixture';

const at = { vaultId: 'v', path: 'trips.md' };
const LONG = `# Long\n\n${Array.from({ length: 900 }, (_, i) => `Line ${i + 1}.`).join('\n')}\n`;

let close = (): void => undefined;
afterEach(() => close());

function opened(text: string) {
  const w = world({ 'trips.md': text });
  close = w.close;
  const ask = request();
  const call = (tool: string, args: Record<string, unknown>) => w.tools.call(tool, { path: 'trips.md', ...args }, ask);
  return {
    ...w,
    edit: (old_text: string, new_text: string) => call('vault_edit', { edits: [{ old_text, new_text }] }),
    propose: (old_text: string, new_text: string) => call('vault_propose', { edits: [{ old_text, new_text }], why: `About ${old_text}` }),
    read: (offset?: number, limit?: number) => call('vault_read', { offset, limit }),
    overwrite: (content: string) => call('vault_write', { mode: 'overwrite', content }),
    call,
  };
}

describe('a proposal after a change of the note', () => {
  /** Each waiting change, by its reason, with the passages it is about. */
  const waiting = (w: ReturnType<typeof opened>) => {
    const read = MrsfSidecar.parse(w.text('trips.md.review.yaml'));
    return read.ok ? Object.fromEntries(read.sidecar.comments().map((one) => [one.text, placesOf(one).map((place) => place.selected_text)])) : read;
  };

  it('holds nothing of what was written in between, and no earlier proposal twice', async () => {
    const w = opened('Alpha\n\nBeta\n\nGamma\n');
    await w.propose('Alpha', 'Alpha, proposed');
    await w.edit('Beta', 'Beta, asked for');
    expect((await w.propose('Gamma', 'Gamma, proposed')).isError).not.toBe(true);
    expect(w.text('trips.md')).toBe('Alpha\n\nBeta, asked for\n\nGamma\n');
    expect(waiting(w)).toEqual({ 'About Alpha': ['Alpha'], 'About Gamma': ['Gamma'] });
  });

  it('holds nothing of what he typed in between', async () => {
    const w = opened('Alpha\n\nBeta\n\nGamma\n');
    await w.propose('Alpha', 'Alpha, proposed');
    w.putOnDisk('trips.md', 'Alpha\n\nBeta, mine\n\nGamma\n');
    await w.propose('Gamma', 'Gamma, proposed');
    expect(waiting(w)).toEqual({ 'About Alpha': ['Alpha'], 'About Gamma': ['Gamma'] });
  });
});

describe('what a model has seen of a note', () => {
  it('does not grow by its own change: a part it read is still a part', async () => {
    const w = opened(LONG);
    await w.read(1, 5);
    expect((await w.edit('Line 1.', 'First line.')).isError).not.toBe(true);
    expect(said(await w.overwrite('# Short\n'))).toContain('you have not seen all of trips.md');
    await w.call('vault_write', { mode: 'append', content: 'The end.\n' });
    expect((await w.overwrite('# Short\n')).isError).toBe(true);
    expect(w.text('trips.md')).toContain('Line 900.');
  });

  it('stays whole over its own changes', async () => {
    const w = opened('One.\n\nTwo.\n');
    await w.read();
    await w.edit('One.', '1.\n\n1b.');
    await w.call('vault_write', { mode: 'append', content: 'End.\n' });
    expect((await w.overwrite('Short.\n')).isError).not.toBe(true);
    expect((await w.overwrite('Shorter.\n')).isError).not.toBe(true);
  });

  it('holds nothing he typed, also after a change of its own', async () => {
    const w = opened('One.\n\nTwo.\n');
    await w.read();
    w.putOnDisk('trips.md', 'One.\n\nTwo. Mine.\n');
    await w.edit('One.', '1.');
    expect((await w.overwrite('Short.\n')).isError).toBe(true);
    const named = await w.call('vault_edit', { edits: [{ starts_with: 'Two', ends_with: 'Mine.', new_text: 'x' }] });
    expect(said(named)).toContain('nowhere in the text you were given');
  });

  it('is enough to name two cells of one row in one call', async () => {
    const w = opened('| A | B |\n|---|---|\n| 1 | 2 |\n');
    await w.read();
    const done = await w.call('vault_edit', { edits: [{ row: '1', column: 'A', new_text: 'x' }, { row: '1', column: 'B', new_text: 'y' }] });
    expect(said(done)).toContain('2 replacements');
    expect(w.text('trips.md')).toBe('| A | B |\n|---|---|\n| x | y |\n');
    expect(await w.steps.list(at)).toHaveLength(1);
  });
});
