import { describe, expect, it, vi } from 'vitest';
import type { OpenDocumentInfo, OpenTabOptions } from '../../../shared/plugin-api/renderer';
import { scanTasks } from '../shared/tasks.js';
import { changeTask, type ChangeTaskPorts } from './change-task.js';

const NOTE = '# Week\n\n- [ ] Call the harbour\n';

interface Tab {
  readonly vaultId: string | null;
  buffer: string;
  saved?: string;
}

/** The open tabs of `tasks.md`, one per vault, found the way the host finds them. */
function harness(tabs: Tab[], closed = true, onSave: (tab: Tab) => unknown = (tab) => (tab.saved = tab.buffer)) {
  const saved: Array<string | null> = [];
  const find = (opts?: OpenTabOptions): Tab | undefined =>
    opts?.vaultId === undefined ? (tabs.length === 1 ? tabs[0] : undefined) : tabs.find((tab) => tab.vaultId === opts.vaultId);
  const changeClosed = vi.fn(async () => closed);
  const ports: ChangeTaskPorts = {
    documents: {
      get: (path, opts) => {
        const tab = find(opts);
        return tab === undefined
          ? null
          : ({ path, vaultId: tab.vaultId, name: path, kind: 'text', dirty: tab.saved !== tab.buffer, buffer: tab.buffer, saved: tab.saved ?? '' } satisfies OpenDocumentInfo);
      },
      setBuffer: (_path, content, opts) => {
        const tab = find(opts);
        if (tab !== undefined) {
          tab.buffer = content;
        }
        return tab !== undefined;
      },
      save: async (_path, opts) => {
        const tab = find(opts)!;
        saved.push(tab.vaultId);
        onSave(tab);
      },
    },
    changeClosed,
  };
  return { ports, saved, changeClosed };
}

const task = (vaultId: string) => scanTasks('tasks.md', NOTE, vaultId)[0]!;
const DONE = { kind: 'done', done: true } as const;

describe('changing a task from the list', () => {
  it('goes to the file when only another vault’s note of the same path is open', async () => {
    const tabs = [{ vaultId: 'a', buffer: NOTE }];
    const h = harness(tabs);
    await expect(changeTask(h.ports, task('b'), DONE)).resolves.toBe('changed');
    expect(tabs[0]!.buffer).toBe(NOTE);
    expect(h.saved).toEqual([]);
    expect(h.changeClosed).toHaveBeenCalledWith(expect.objectContaining({ vaultId: 'b' }), DONE);
  });

  it('changes and saves the tab of the task’s own vault when both are open', async () => {
    const tabs = [
      { vaultId: 'a', buffer: NOTE },
      { vaultId: 'b', buffer: `${NOTE}unsaved\n` },
    ];
    const h = harness(tabs);
    await expect(changeTask(h.ports, task('b'), DONE)).resolves.toBe('changed');
    expect(tabs[0]!.buffer).toBe(NOTE);
    expect(tabs[1]!.buffer).toMatch(/- \[x\] Call the harbour ✅ .*\nunsaved\n$/);
    expect(h.saved).toEqual(['b']);
    expect(h.changeClosed).not.toHaveBeenCalled();
  });

  it('reaches a tab that belongs to no vault', async () => {
    const tabs = [{ vaultId: null, buffer: NOTE }];
    await expect(changeTask(harness(tabs).ports, task(''), { kind: 'due', due: '2030-01-02' })).resolves.toBe('changed');
    expect(tabs[0]!.buffer).toContain('📅 2030-01-02');
  });

  it('refuses when the task is gone from the tab, or the file was left alone', async () => {
    await expect(changeTask(harness([{ vaultId: 'a', buffer: '# Week\n' }]).ports, task('a'), DONE)).resolves.toBe('refused');
    await expect(changeTask(harness([], false).ports, task('a'), DONE)).resolves.toBe('refused');
  });

  it('tells a change that only the tab holds from one that the version on disk replaced', async () => {
    const cancelled = harness([{ vaultId: 'a', buffer: NOTE }], true, () => undefined);
    await expect(changeTask(cancelled.ports, task('a'), DONE)).resolves.toBe('unsaved');
    const diskTaken = harness([{ vaultId: 'a', buffer: NOTE }], true, (tab) => Object.assign(tab, { buffer: NOTE, saved: NOTE }));
    await expect(changeTask(diskTaken.ports, task('a'), DONE)).resolves.toBe('refused');
  });
});
