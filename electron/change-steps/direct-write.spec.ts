import { afterEach, describe, expect, it } from 'vitest';
import type { VaultCallOptions } from '../../shared/vault-tools';
import { openRange } from '../../shared/change-steps';
import { request, said, world } from './direct-write.fixture';

const NOTE = '# Trips\n\nOur trips.\n\n| Year | Trip | Remark |\n| --- | --- | --- |\n| 2021 | Lake | By night train and bus. |\n| 2022 | Island | By car. |\n\nLast line.\n';
const at = { vaultId: 'v', path: 'trips.md' };

let close = (): void => undefined;
afterEach(() => close());

function opened(files: Record<string, string> = { 'trips.md': NOTE }) {
  const w = world(files);
  close = w.close;
  const edit = (options: VaultCallOptions, old_text: string, new_text: string, path = 'trips.md') => w.tools.call('vault_edit', { path, edits: [{ old_text, new_text }] }, options);
  const range = async (steps = w.steps, note = at) => {
    const list = await steps.list(note);
    return { first: list[0]!.id, last: list.at(-1)!.id };
  };
  return { ...w, edit, range };
}

describe('a change he asked for', () => {
  it('is in the file at once, asks nothing, and Undo gives the text before byte for byte', async () => {
    const w = opened();
    const result = await w.edit(request(), 'Our trips.', 'Our trips since 2021.');
    expect(result.isError).not.toBe(true);
    expect(w.asks).toEqual([]);
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Our trips.', 'Our trips since 2021.'));
    expect(await w.steps.undo({ ...at, range: await w.range() })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE);
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('is one step for all its writes, and one per note', async () => {
    const w = opened({ 'trips.md': NOTE, 'ideas.md': 'One idea.\n' });
    const ask = request();
    await w.edit(ask, 'Our trips.', 'Trips.');
    await w.edit(ask, 'Last line.', 'The end.');
    await w.edit(ask, 'One idea.', 'Two ideas.', 'ideas.md');
    expect(await w.steps.list(at)).toHaveLength(1);
    await w.steps.undo({ ...at, range: await w.range() });
    expect(w.text('trips.md')).toBe(NOTE);
    expect(w.text('ideas.md')).toBe('Two ideas.\n');
    expect(await w.steps.list({ vaultId: 'v', path: 'ideas.md' })).toHaveLength(1);
  });

  it('can be taken back after a restart, also when he typed on meanwhile', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    w.putOnDisk('trips.md', w.onDisk('trips.md')!.replace('Last line.', 'Last line. And mine.'));
    const steps = w.restarted();
    expect(await steps.undo({ ...at, range: await w.range(steps) })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('Last line.', 'Last line. And mine.'));
  });

  it('joins unsaved typing and stays unsaved; Undo leaves both the typing and the file alone', async () => {
    const w = opened();
    const tab = w.tab('trips.md', NOTE.replace('Last line.', 'Half a sen'));
    const result = await w.edit(request(), 'Our trips.', 'Trips.');
    expect(said(result)).toContain('not saved yet');
    expect(tab.buffer).toContain('Trips.');
    expect(tab.buffer).toContain('Half a sen');
    expect(w.onDisk('trips.md')).toBe(NOTE);
    expect(await w.steps.undo({ ...at, range: await w.range() })).toEqual({ kind: 'done', unsaved: true });
    expect(tab.buffer).toBe(NOTE.replace('Last line.', 'Half a sen'));
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('can still be taken back when the tab in which it was undone is discarded', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    const tab = w.tab('trips.md', w.onDisk('trips.md')!.replace('Last line.', 'Half a sen'));
    const range = await w.range();
    expect(await w.steps.undo({ ...at, range })).toEqual({ kind: 'done', unsaved: true });
    expect(await w.steps.undo({ ...at, range })).toEqual({ kind: 'done', unsaved: true });
    tab.buffer = tab.saved;
    expect(openRange(await w.steps.list(at), w.text('trips.md'))).not.toBeNull();
    expect(await w.steps.undo({ ...at, range })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE);
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('is saved where the tab had nothing unsaved', async () => {
    const w = opened();
    w.tab('trips.md');
    await w.edit(request(), 'Our trips.', 'Trips.');
    expect(w.onDisk('trips.md')).toContain('Trips.');
  });

  it('writes nothing when the text before cannot be kept', async () => {
    const w = opened();
    w.state.replace = async () => {
      throw new Error('disk full');
    };
    const result = await w.edit(request(), 'Our trips.', 'Trips.');
    expect(result.isError).toBe(true);
    expect(said(result)).toContain('could not be kept, so nothing was written');
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('loses nothing when the file changes in the very moment, and leaves no step', async () => {
    const w = opened();
    w.state.beforeWrite = () => w.putOnDisk('trips.md', 'Synced from elsewhere.\n');
    const result = await w.edit(request(), 'Our trips.', 'Trips.');
    expect(result.isError).toBe(true);
    expect(w.onDisk('trips.md')).toBe('Synced from elsewhere.\n');
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('keeps the earlier write of the request when a later one is refused', async () => {
    const w = opened();
    const ask = request();
    await w.edit(ask, 'Our trips.', 'Trips.');
    w.state.beforeWrite = () => w.putOnDisk('trips.md', `${w.onDisk('trips.md')!}Mine.\n`);
    expect((await w.edit(ask, 'Last line.', 'The end.')).isError).toBe(true);
    w.state.beforeWrite = () => undefined;
    await w.steps.undo({ ...at, range: await w.range() });
    expect(w.onDisk('trips.md')).toBe(`${NOTE}Mine.\n`);
  });

  it('leaves no step for a note the request made itself', async () => {
    const w = opened();
    const ask = request({ write: 'auto' });
    await w.tools.call('vault_write', { path: 'new.md', mode: 'create', content: 'One.\n' }, ask);
    await w.edit(ask, 'One.', 'Two.', 'new.md');
    expect(w.text('new.md')).toBe('Two.\n');
    expect(await w.steps.list({ vaultId: 'v', path: 'new.md' })).toEqual([]);
  });

  it('asks once for a note the request makes, and keeps what he wrote into it since', async () => {
    const w = opened();
    const ask = request();
    const note = { vaultId: 'v', path: 'new.md' };
    await w.tools.call('vault_write', { path: 'new.md', mode: 'create', content: 'One.\n\nTwo.\n' }, ask);
    await w.edit(ask, 'One.', '1.', 'new.md');
    await w.edit(ask, 'Two.', '2.', 'new.md');
    expect(w.asks).toEqual(['new.md']);
    w.putOnDisk('new.md', '1.\n\n2.\n\nMine.\n');
    await w.edit(ask, '1.', 'Mine is gone.', 'new.md');
    expect(await w.steps.list(note)).toMatchObject([{ before: '1.\n\n2.\n\nMine.\n' }]);
    expect(w.asks).toEqual(['new.md']);
  });

  it('asks first where writing is off, and writes nothing on a no', async () => {
    const w = opened();
    w.state.confirm = false;
    await w.edit(request({ write: 'off' }), 'Our trips.', 'Trips.');
    expect(w.onDisk('trips.md')).toBe(NOTE);
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('goes with a note deleted outside Drey, and stays while the note is there or its text is in a tab', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    await w.steps.goneOutside('v', ['trips.md']);
    expect(await w.steps.list(at)).toHaveLength(1);
    w.tab('trips.md');
    w.remove('trips.md');
    await w.steps.goneOutside('v', ['trips.md']);
    expect(await w.steps.list(at)).toHaveLength(1);
    w.closeTab('trips.md');
    await w.steps.goneOutside('v', ['trips.md']);
    expect(await w.steps.list(at)).toEqual([]);
  });

  it('keeps the line ends of a file that mixes both', async () => {
    const mixed = 'one\r\ntwo\nthree\r\n';
    const w = opened({ 'trips.md': mixed });
    await w.edit(request(), 'two', 'TWO');
    expect(w.onDisk('trips.md')).toBe('one\r\nTWO\nthree\r\n');
    await w.steps.undo({ ...at, range: await w.range() });
    expect(w.onDisk('trips.md')).toBe(mixed);
  });
});

describe('a whole note overwritten', () => {
  const overwrite = { path: 'trips.md', mode: 'overwrite', content: '# Trips\n' };

  it('is refused while the model has not seen all of it as it is now', async () => {
    const w = opened();
    const ask = request();
    expect(said(await w.tools.call('vault_write', overwrite, ask))).toContain('you have not seen all of trips.md');
    ask.given!.whole('v', 'trips.md', NOTE);
    w.putOnDisk('trips.md', `${NOTE}Mine.\n`);
    expect((await w.tools.call('vault_write', overwrite, ask)).isError).toBe(true);
    expect(w.onDisk('trips.md')).toBe(`${NOTE}Mine.\n`);
    await w.tools.call('vault_read', { path: 'trips.md' }, ask);
    expect((await w.tools.call('vault_write', overwrite, ask)).isError).not.toBe(true);
    await w.steps.undo({ ...at, range: await w.range() });
    expect(w.onDisk('trips.md')).toBe(`${NOTE}Mine.\n`);
  });

  it('is refused again once the answer that showed it was cleared, unless the text also stands in the message or in the model\'s own call', async () => {
    const w = opened();
    const args = { path: 'trips.md' };
    const ask = request();
    await w.tools.call('vault_read', args, ask);
    ask.given!.cleared(args);
    expect(said(await w.tools.call('vault_write', overwrite, ask))).toContain('you have not seen all of trips.md');
    await w.tools.call('vault_read', args, ask);
    ask.given!.cleared({ path: 'other.md' });
    expect((await w.tools.call('vault_write', overwrite, ask)).isError).not.toBe(true);
    ask.given!.cleared(args);
    expect((await w.tools.call('vault_write', { ...overwrite, content: NOTE }, ask)).isError).not.toBe(true);
    const attached = request();
    attached.given!.whole('v', 'trips.md', NOTE);
    await w.tools.call('vault_read', args, attached);
    attached.given!.cleared(args);
    expect((await w.tools.call('vault_write', overwrite, attached)).isError).not.toBe(true);
  });
});

describe('a passage by its name', () => {
  it('replaces a table cell and a passage without the model copying them, and says what went', async () => {
    const w = opened();
    const ask = request();
    ask.given!.whole('v', 'trips.md', NOTE);
    const edits = [
      { row: '2021', column: 'Remark', new_text: 'Night train, bus.' },
      { starts_with: 'Our', ends_with: 'trips.', new_text: 'Since 2021.' },
    ];
    const result = await w.tools.call('vault_edit', { path: 'trips.md', edits }, ask);
    expect(w.onDisk('trips.md')).toBe(NOTE.replace('By night train and bus.', 'Night train, bus.').replace('Our trips.', 'Since 2021.'));
    expect(said(result)).toContain('Replaced: ');
  });

  it('writes nothing when he changed the passage since the model read it', async () => {
    const w = opened();
    const ask = request();
    ask.given!.whole('v', 'trips.md', NOTE);
    const now = NOTE.replace('night train and bus', 'night train, bus and a boat');
    w.putOnDisk('trips.md', now);
    const result = await w.tools.call('vault_edit', { path: 'trips.md', edits: [{ row: '2021', column: 'Remark', new_text: 'Short.' }] }, ask);
    expect(result.isError).toBe(true);
    expect(w.onDisk('trips.md')).toBe(now);
  });
});

describe('Undo', () => {
  it('asks where he wrote in the same place, and writes only what he answered', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    const mine = w.onDisk('trips.md')!.replace('Trips.', 'Trips, says me.');
    w.putOnDisk('trips.md', mine);
    const range = await w.range();
    const asked = await w.steps.undo({ ...at, range });
    expect(asked).toMatchObject({ kind: 'ask', clashes: [{ now: 'Trips, says me.\n', before: 'Our trips.\n' }] });
    expect(w.onDisk('trips.md')).toBe(mine);
    const clashes = asked.kind === 'ask' ? asked.clashes : [];
    // He typed on while the question stood: the old answer is not used for the new text.
    w.putOnDisk('trips.md', mine.replace('says me', 'says me again'));
    expect((await w.steps.undo({ ...at, range, settled: { clashes, answers: ['before'] } })).kind).toBe('ask');
    expect(w.onDisk('trips.md')).toContain('says me again');
    w.putOnDisk('trips.md', mine);
    expect(await w.steps.undo({ ...at, range, settled: { clashes, answers: ['before'] } })).toEqual({ kind: 'done', unsaved: false });
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('writes nothing and keeps the step when the note changes in that moment', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    w.state.beforeWrite = () => w.putOnDisk('trips.md', 'Synced.\n');
    expect(await w.steps.undo({ ...at, range: await w.range() })).toEqual({ kind: 'not-written' });
    expect(w.onDisk('trips.md')).toBe('Synced.\n');
    expect(await w.steps.list(at)).toHaveLength(1);
  });

  it('is gone with the step, and Done touches no text', async () => {
    const w = opened();
    await w.edit(request(), 'Our trips.', 'Trips.');
    const range = await w.range();
    const text = w.onDisk('trips.md');
    await w.steps.finish(at, range);
    expect(w.onDisk('trips.md')).toBe(text);
    expect(await w.steps.undo({ ...at, range })).toEqual({ kind: 'gone' });
  });
});

describe('who else writes', () => {
  it('a proposal waits beside the note although the conversation writes', async () => {
    const w = opened();
    const ask = request();
    const result = await w.tools.call('vault_propose', { path: 'trips.md', edits: [{ old_text: 'Our trips.', new_text: 'Trips.' }], why: 'Shorter.' }, ask);
    expect(said(result)).toContain('It is not written into the note');
    expect(w.onDisk('trips.md')).toBe(NOTE);
    expect(w.onDisk('trips.md.review.yaml')).toContain('Shorter.');
  });

  it('a program from outside is asked as ever, and leaves a step too', async () => {
    const w = opened();
    await w.edit({ origin: 'mcp', write: 'confirm' }, 'Our trips.', 'Trips.');
    expect(w.asks).toEqual(['trips.md']);
    await w.steps.undo({ ...at, range: await w.range() });
    expect(w.onDisk('trips.md')).toBe(NOTE);
  });

  it('a program from outside still writes when its step cannot be kept', async () => {
    const w = opened();
    w.state.replace = async () => {
      throw new Error('disk full');
    };
    expect((await w.edit({ origin: 'mcp', write: 'confirm' }, 'Our trips.', 'Trips.')).isError).not.toBe(true);
    expect(w.onDisk('trips.md')).toContain('Trips.');
  });

  it('offers proposing only to a conversation that writes, and the reason only where a change waits', () => {
    const w = opened();
    const names = (options: VaultCallOptions): string[] => w.tools.list(options).map((tool) => tool.name);
    const edit = (options: VaultCallOptions) => w.tools.list(options).find((tool) => tool.name === 'vault_edit')!.inputSchema.properties;
    expect(names(request())).toContain('vault_propose');
    expect(edit(request())).not.toHaveProperty('why');
    const waits = request({ steps: undefined });
    expect(names(waits)).not.toContain('vault_propose');
    expect(edit(waits)).toHaveProperty('why');
    expect(names({ origin: 'mcp', write: 'confirm' })).not.toContain('vault_propose');
  });
});
