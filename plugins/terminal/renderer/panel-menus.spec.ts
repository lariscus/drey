import { describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TerminalProfile } from '../shared/protocol';
import { askBeforeClosing } from './close-ask';
import { profileMenuEntries } from './panel-menus';

function profile(id: string, source: TerminalProfile['source'], extra: Partial<TerminalProfile> = {}): TerminalProfile {
  return { id, name: id, kind: 'custom', detected: true, source, hidden: false, isDefault: false, program: `${id}.exe`, args: [], ...extra };
}

function fakeApi(settings: Record<string, unknown> = {}, confirm = true, running: () => Promise<unknown> = async () => 0): { api: DreyPluginApi; confirm: ReturnType<typeof vi.fn>; invoke: ReturnType<typeof vi.fn> } {
  const ask = vi.fn(async () => confirm);
  const invoke = vi.fn(running);
  const api = {
    i18n: { t: (key: string, params?: Record<string, unknown>) => (params ? `${key}${JSON.stringify(params)}` : key) },
    settings: { get: async (key: string) => settings[key] },
    ui: { confirm: ask },
    backend: { invoke },
  } as unknown as DreyPluginApi;
  return { api, confirm: ask, invoke };
}

describe('the profile picker entries (board Picker, req-601c)', () => {
  it('lists the default first, the other programs after a line with their tag, and Terminal settings at the foot', () => {
    const { api } = fakeApi();
    const entries = profileMenuEntries(
      api,
      [
        profile('pwsh', 'powershell', { isDefault: true }),
        profile('cmd', 'builtin'),
        profile('vs', 'visualstudio'),
        profile('Debian', 'wsl', { hidden: true }),
        profile('Ubuntu', 'wsl'),
        profile('Git Bash', 'git'),
        profile('Node REPL', 'windowsterminal'),
      ],
      () => undefined,
      () => undefined,
    );
    const shape = entries.map((entry) => (entry.kind === 'separator' ? '—' : `${entry.label}${entry.tag !== undefined ? ` [${entry.tag}]` : ''}`));
    expect(shape).toEqual([
      'pwsh [terminal.picker.default]',
      'cmd',
      'vs',
      '—',
      'Ubuntu [terminal.source.wsl]',
      'Git Bash [terminal.source.git]',
      'Node REPL [terminal.source.windows_terminal]',
      '—',
      'terminal.picker.settings',
    ]);
  });
});

describe('the ask before closing a running program (req-601c)', () => {
  const panes = [{ liveSession: 's1' }, { liveSession: null }, { liveSession: 's2' }];

  it('asks when the main side does not answer: nobody knows then what would end', async () => {
    const broken = fakeApi({}, false, () => Promise.reject(new Error('gone')));
    expect(await askBeforeClosing(broken.api, panes)).toBe(false);
    expect(broken.confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'terminal.confirm.close_running{"n":2}' }));
  });

  it('asks once for all its panes, only while something runs, and the answer decides', async () => {
    const quiet = fakeApi();
    expect(await askBeforeClosing(quiet.api, panes)).toBe(true);
    expect(quiet.invoke.mock.calls).toEqual([['closing', { sessionIds: ['s1', 's2'] }]]);
    expect(quiet.confirm).not.toHaveBeenCalled();
    const no = fakeApi({}, false, async () => 2);
    expect(await askBeforeClosing(no.api, panes)).toBe(false);
    expect(no.confirm).toHaveBeenCalledWith(expect.objectContaining({ message: 'terminal.confirm.close_running{"n":2}', danger: true }));
  });

  it('never asks with the setting off or for an ended shell', async () => {
    const off = fakeApi({ confirmClose: false }, true, async () => 2);
    expect(await askBeforeClosing(off.api, panes)).toBe(true);
    const ended = fakeApi({}, true, async () => 2);
    expect(await askBeforeClosing(ended.api, [{ liveSession: null }])).toBe(true);
    for (const { confirm } of [off, ended]) {
      expect(confirm).not.toHaveBeenCalled();
    }
  });
});
