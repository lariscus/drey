import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import type { OpenDocsReply } from '../../shared/ipc-api';
import { OpenDocsBridge } from './open-docs-bridge';

vi.mock('electron', () => ({}));

function bridge(reply: OpenDocsReply | null): OpenDocsBridge {
  const send = (_channel: string, request: { id: number }): void => made.resolveReply(request.id, reply ?? {});
  const window = { webContents: { isDestroyed: () => false, send } } as unknown as BrowserWindow;
  const made: OpenDocsBridge = new OpenDocsBridge(() => (reply === null ? null : window));
  return made;
}

describe('OpenDocsBridge.apply', () => {
  const change = { before: 'a', after: 'b' };
  const options = { save: true, origin: 'mcp', reveal: true };

  it('hands on what became of the change, and says when no answer came', async () => {
    expect(await bridge({ outcome: 'undone' }).apply('v1', 'a.md', change, options)).toBe('undone');
    expect(await bridge({}).apply('v1', 'a.md', change, options)).toBe('unanswered');
    expect(await bridge(null).apply('v1', 'a.md', change, options)).toBe('unanswered');
  });
});

describe('OpenDocsBridge.relink', () => {
  it('tells a tab that refused from a window that gave no answer', async () => {
    expect(await bridge({ applied: true }).relink('v1', 'a.md', [])).toBe(true);
    expect(await bridge({ applied: false }).relink('v1', 'a.md', [])).toBe(false);
    expect(await bridge({}).relink('v1', 'a.md', [])).toBeNull();
    expect(await bridge(null).relink('v1', 'a.md', [])).toBeNull();
  });
});

describe('OpenDocsBridge.settle', () => {
  it('takes silence for work that may be unsaved; only without a window nothing can be', async () => {
    expect(await bridge({ settled: true }).settle('v1', 'a.drawio')).toBe(true);
    expect(await bridge({ settled: false }).settle('v1', 'a.drawio')).toBe(false);
    expect(await bridge({}).settle('v1', 'a.drawio')).toBe(false);
    expect(await bridge(null).settle('v1', 'a.drawio')).toBe(true);
  });
});

describe('OpenDocsBridge.unsaved', () => {
  it('names vault files by vault, files from elsewhere without one', async () => {
    const reply = { buffers: [{ vaultId: 'v1', path: 'a.md', content: 'x', dirty: true }], external: ['C:/repo/b.md'] };
    expect(await bridge(reply).unsaved()).toEqual([{ vaultId: 'v1', path: 'a.md' }, { vaultId: null, path: 'C:/repo/b.md' }]);
    expect((await bridge(reply).dirty()).map((buffer) => buffer.path)).toEqual(['a.md']);
  });

  it('is null without a window or an answer, never an empty list', async () => {
    expect(await bridge(null).unsaved()).toBeNull();
    expect(await bridge({}).unsaved()).toBeNull();
    expect(await bridge({ buffers: [] }).unsaved()).toEqual([]);
  });
});
