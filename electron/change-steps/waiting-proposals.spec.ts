import { afterEach, describe, expect, it } from 'vitest';
import { MrsfSidecar, placesOf } from '../../shared/review';
import { suggestSession, type VaultCallOptions } from '../../shared/vault-tools';
import { request, said, world } from './direct-write.fixture';

/** Proposals that wait beside a note: whoever reads it hears of them, and none of them comes a second time. */
const NOTE = '# 2027\n\nText before.\n\n\n\n## Open\n\n- Ferry\n';
const SECTION = '## Rules for the plan (details)\n\n- Quiet\n- Few people\n';

let close = (): void => undefined;
afterEach(() => close());

function opened() {
  const w = world({ 'plan.md': NOTE });
  close = w.close;
  const call = (name: string, args: Record<string, unknown>, options: VaultCallOptions) => w.tools.call(name, { path: 'plan.md', ...args }, options);
  const insert = (anchor: string, text: string, options: VaultCallOptions, name = 'vault_propose') =>
    call(name, { edits: [{ old_text: anchor, new_text: text }], why: 'The rules are missing.' }, options);
  const open = () => {
    const read = MrsfSidecar.parse(w.onDisk('plan.md.review.yaml') ?? '');
    return read.ok ? read.sidecar.comments().filter((one) => !one.resolved) : [];
  };
  return { ...w, call, insert, open };
}
const review = (author: string): VaultCallOptions => ({ origin: 'assistant', write: 'confirm', suggest: suggestSession(author, true) });

describe('a note with proposals that wait', () => {
  it('says so to whoever reads it, with the passage and both wordings as data', async () => {
    const w = opened();
    await w.insert('Text before.', 'Text before.\n\n' + SECTION, request());
    await w.insert('Ferry', 'Night ferry', request());
    const text = said(await w.call('vault_read', {}, request()));
    expect(text).toContain('2 proposals wait');
    expect(text).toContain('Rules for the plan (details)');
    expect(text).toContain('"old":"Ferry"');
    expect(text).toContain('"new":"Night ferry"');
  });

  it('says nothing where none waits, and keeps a long list short', async () => {
    const w = opened();
    expect(said(await w.call('vault_read', {}, request()))).not.toContain('proposal');
    const long = NOTE + Array.from({ length: 30 }, (_, n) => `\nLine ${n} of the list.\n`).join('');
    w.putOnDisk('plan.md', long);
    for (let n = 0; n < 30; n++) {
      await w.insert(`Line ${n} of`, `Line ${n} ${'very '.repeat(200)}long of`, request());
    }
    const text = said(await w.call('vault_read', {}, request()));
    expect(text).toContain('30 proposals wait');
    expect(text.length - long.length).toBeLessThan(6000);
  });

  it('does not take the same section a second time, whatever blank line it is put at', async () => {
    const w = opened();
    await w.insert('Text before.', 'Text before.\n\n' + SECTION, request());
    const again = await w.insert('## Open', `${SECTION}\n\n## Open`, request());
    expect(w.open()).toHaveLength(1);
    expect(again.isError).not.toBe(true);
    expect(placesOf(w.open()[0]!)).toHaveLength(1);
  });

  it('leaves the same section of another reviewer to the owner', async () => {
    const w = opened();
    await w.insert('Text before.', 'Text before.\n\n' + SECTION, request());
    const again = await w.insert('## Open', `${SECTION}\n\n## Open`, review('Editor'), 'vault_edit');
    expect(again.isError).toBe(true);
    expect(w.open()).toHaveLength(1);
  });
});

describe('two asks after each other', () => {
  it('the second reads the text the first wrote, in its unsaved tab too', async () => {
    const w = opened();
    const tab = w.tab('plan.md', NOTE.replace('Ferry', 'Ferry and'));
    await w.insert('Text before.', 'Text before.\n\n' + SECTION, request(), 'vault_edit');
    expect(tab.saved).toBe(NOTE);
    expect(said(await w.call('vault_read', {}, request()))).toContain('Rules for the plan (details)');
  });

  it('the text once written is not in the way of a further change', async () => {
    const w = opened();
    await w.insert('Text before.', 'Text before.\n\n' + SECTION, request(), 'vault_edit');
    expect(w.text('plan.md').split('## Rules')).toHaveLength(2);
    await w.insert('Ferry', 'Night ferry', request(), 'vault_edit');
    expect(w.text('plan.md').split('## Rules')).toHaveLength(2);
  });
});
