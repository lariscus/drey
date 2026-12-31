// i18n: catalog
import type { DreyPluginApi, TerminalHandle } from '../../../shared/plugin-api/renderer';
import type { TerminalProfile, TerminalProfileSource } from '../shared/protocol';
import { openTerminalMenu, type TerminalMenuEntry } from './menu';
import type { TabView } from './panel-header';

/** The quiet tag of a profile from another program (board Picker); the built-ins, PowerShell and Visual Studio carry none. */
const SOURCE_TAG: Partial<Record<TerminalProfileSource, Parameters<DreyPluginApi['i18n']['t']>[0]>> = {
  wsl: 'terminal.source.wsl',
  git: 'terminal.source.git',
  fragment: 'terminal.source.fragment',
  windowsterminal: 'terminal.source.windows_terminal',
  ssh: 'terminal.source.ssh',
  own: 'terminal.source.own',
};

/** The shells of Windows itself and its developer tools come first, the other programs' after a line. */
const FIRST_GROUP: ReadonlySet<TerminalProfileSource> = new Set(['builtin', 'powershell', 'visualstudio']);

/**
 * *New terminal with profile* (board Picker): the profiles that
 * are not hidden, the default marked, the other programs' profiles after a
 * line with their source as quiet text, *Terminal settings* at the foot.
 */
export function profileMenuEntries(
  api: DreyPluginApi,
  profiles: readonly TerminalProfile[],
  pick: (profile: TerminalProfile) => void,
  openSettings: () => void,
): TerminalMenuEntry[] {
  const shown = profiles.filter((profile) => !profile.hidden);
  const row = (profile: TerminalProfile): TerminalMenuEntry => {
    const tagKey = profile.isDefault ? 'terminal.picker.default' : SOURCE_TAG[profile.source];
    return {
      kind: 'item',
      icon: 'terminal',
      label: profile.name,
      ...(tagKey !== undefined ? { tag: api.i18n.t(tagKey) } : {}),
      run: () => pick(profile),
    };
  };
  const first = shown.filter((profile) => profile.isDefault || FIRST_GROUP.has(profile.source)).map(row);
  const second = shown.filter((profile) => !profile.isDefault && !FIRST_GROUP.has(profile.source)).map(row);
  const separator: TerminalMenuEntry = { kind: 'separator' };
  return [
    ...first,
    ...(second.length > 0 ? [separator, ...second] : []),
    separator,
    { kind: 'item', icon: 'settings', label: api.i18n.t('terminal.picker.settings'), run: openSettings },
  ];
}

/** A pane's right-click menu: Copy, Paste, Select all, Clear. */
export function paneContextEntries(api: DreyPluginApi, handle: TerminalHandle): TerminalMenuEntry[] {
  return [
    { kind: 'item', label: api.i18n.t('terminal.action.copy'), tag: 'Ctrl+C', disabled: !handle.hasSelection(), run: () => void handle.copy() },
    { kind: 'item', label: api.i18n.t('terminal.action.paste'), tag: 'Ctrl+V', run: () => void handle.paste().then(() => handle.focus()) },
    { kind: 'item', label: api.i18n.t('terminal.action.select_all'), run: () => handle.selectAll() },
    { kind: 'separator' },
    { kind: 'item', label: api.i18n.t('terminal.action.clear'), run: () => handle.clear() },
  ];
}

/** *More* under its button: every session as a row (a narrow side dock). */
export function openMoreMenu(api: DreyPluginApi, anchor: HTMLElement, views: readonly TabView[], activate: (tabId: string) => void): void {
  const box = anchor.getBoundingClientRect();
  const entries = views.map((view): TerminalMenuEntry => ({ kind: 'item', icon: view.glyph, label: view.label, run: () => activate(view.id) }));
  openTerminalMenu(api, { left: box.left, top: box.bottom }, api.i18n.t('terminal.tabs.label'), entries, { restoreFocus: anchor });
}

/** A right-click in a pane: its menu at the pointer; nothing before the terminal exists. */
export function openPaneMenu(api: DreyPluginApi, event: MouseEvent, handle: TerminalHandle | null): void {
  if (handle === null) {
    return;
  }
  event.preventDefault();
  openTerminalMenu(api, { left: event.clientX, top: event.clientY }, api.i18n.t('terminal.menu.label'), paneContextEntries(api, handle));
}
