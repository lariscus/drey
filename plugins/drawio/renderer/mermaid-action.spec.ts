import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, MermaidBlock } from '../../../shared/plugin-api/renderer';
import { MermaidToDrawing } from './mermaid-action';

function setUp(answer: unknown = { svg: '<svg/>' }) {
  const saved: unknown[] = [];
  const said: string[] = [];
  const open = vi.fn();
  const api = {
    i18n: { t: (key: string) => key },
    backend: { invoke: async (channel: string) => (channel === 'hasEditor' ? true : answer) },
    vault: { saveAsset: async (_bytes: Uint8Array, ext: string, note: string, opts: unknown) => (saved.push([ext, note, opts]), 'attachments/what-decides.drawio.svg') },
    documents: { get: () => null },
    ui: { toast: ({ text }: { text: string }) => said.push(text), showMessage: async (text: string) => void said.push(text) },
  } as unknown as DreyPluginApi;
  const replace = vi.fn(() => true);
  const block: MermaidBlock = { source: 'graph LR', mistake: null, isEditable: true, heading: 'What decides', note: { path: 'Heating/a.md', vaultId: 'v' }, isOutside: false, replace };
  return { action: new MermaidToDrawing(api, open), block, replace, open, saved, said };
}

describe('Edit as draw.io drawing', () => {
  it('keeps the drawing beside the note, puts it in the place of the block and opens it', async () => {
    const { action, block, replace, open, saved } = setUp();
    await action.run(block);
    expect(saved).toEqual([['drawio.svg', 'Heating/a.md', { vaultId: 'v', name: 'what-decides' }]]);
    expect(replace).toHaveBeenCalledExactlyOnceWith('![diagram](attachments/what-decides.drawio.svg)');
    expect(open).toHaveBeenCalledExactlyOnceWith({ path: 'Heating/attachments/what-decides.drawio.svg', vaultId: 'v' });
  });

  it('leaves the note alone when the text has a mistake, and names the file when the block was changed meanwhile', async () => {
    const wrong = setUp({ mistake: 'line 2' });
    await wrong.action.run(wrong.block);
    expect([wrong.saved, wrong.replace.mock.calls, wrong.said]).toEqual([[], [], ['drawio.from_mermaid.failed']]);
    const moved = setUp();
    moved.replace.mockReturnValue(false);
    await moved.action.run(moved.block);
    expect([moved.open.mock.calls, moved.said]).toEqual([[], ['drawio.not_embedded']]);
  });

  it('says why it cannot be used', async () => {
    const { action, block } = setUp();
    expect(action.refusal(block)).toBeNull();
    expect(action.refusal({ ...block, mistake: 'x' })).toBe('drawio.from_mermaid.mistake');
    expect(action.refusal({ ...block, note: null })).toBe('drawio.from_mermaid.unsaved');
    expect(action.refusal({ ...block, note: null, isOutside: true })).toBe('drawio.from_mermaid.outside');
    expect(action.refusal({ ...block, isEditable: false })).toBe('drawio.from_mermaid.read_only');
  });
});
