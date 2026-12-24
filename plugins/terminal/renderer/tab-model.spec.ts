import { describe, expect, it } from 'vitest';
import { TerminalTabs } from './tab-model';

const SPEC = { profileId: 'cmd', profileName: 'Command Prompt', cwd: 'C:/vault' };

describe('terminal tabs model (req-601b)', () => {
  it('adds tabs, the newest active, and labels them by title, else the profile', () => {
    const tabs = new TerminalTabs();
    const first = tabs.addTab(SPEC);
    tabs.addTab({ ...SPEC, profileName: 'Windows PowerShell' });
    expect(tabs.tabs).toHaveLength(2);
    expect(tabs.label(tabs.activeTab!).text).toBe('Windows PowerShell');
    first.title = 'htop';
    expect(tabs.label(tabs.tabs[0]!).text).toBe('htop');
  });

  it('splits the focused pane, closes panes and drops a tab with its last pane', () => {
    const tabs = new TerminalTabs();
    const a = tabs.addTab(SPEC);
    const b = tabs.split('right', SPEC)!;
    expect(tabs.focusedPane?.id).toBe(b.id);
    expect(tabs.panesOf(tabs.activeTab!).map((pane) => pane.id)).toEqual([a.id, b.id]);
    expect(tabs.closePane(b.id)).toBe(false);
    expect(tabs.focusedPane?.id).toBe(a.id);
    expect(tabs.closePane(a.id)).toBe(true);
    expect(tabs.tabs).toHaveLength(0);
    expect(tabs.activeTab).toBeNull();
  });

  it('cycles through the tabs both ways and wraps', () => {
    const tabs = new TerminalTabs();
    tabs.addTab(SPEC);
    tabs.addTab(SPEC);
    tabs.addTab(SPEC);
    const ids = tabs.tabs.map((tab) => tab.id);
    tabs.cycle(1);
    expect(tabs.activeTab?.id).toBe(ids[0]);
    tabs.cycle(-1);
    expect(tabs.activeTab?.id).toBe(ids[2]);
  });

  it('marks a tab busy while a live pane runs a program, and reports the exit', () => {
    const tabs = new TerminalTabs();
    const pane = tabs.addTab(SPEC);
    const tab = tabs.activeTab!;
    pane.busy = true;
    expect(tabs.busy(tab)).toBe(true);
    pane.exitCode = 2;
    expect(tabs.busy(tab)).toBe(false);
    expect(tabs.label(tab).exitCode).toBe(2);
  });

  it('closing the active tab activates its neighbour', () => {
    const tabs = new TerminalTabs();
    tabs.addTab(SPEC);
    tabs.addTab(SPEC);
    const [first, second] = tabs.tabs.map((tab) => tab.id);
    expect(tabs.closeTab(second!)).toHaveLength(1);
    expect(tabs.activeTab?.id).toBe(first);
  });
});
