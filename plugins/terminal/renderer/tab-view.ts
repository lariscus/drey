// i18n: catalog
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { TabView } from './panel-header';
import type { TabState, TerminalTabs } from './tab-model';

/** One session tab as the header draws it (req-601b): label, exit, busy dot, tooltip, glyph. */
export function tabView(api: DreyPluginApi, tabs: TerminalTabs, tab: TabState, active: boolean): TabView {
  const label = tabs.label(tab);
  const pane = tabs.pane(tab.focused);
  const count = tabs.panesOf(tab).length;
  const tooltipArgs = { profile: pane?.profileName ?? '', folder: pane?.cwd ?? '' };
  return {
    id: tab.id,
    label: label.exitCode !== null ? api.i18n.t('terminal.state.exited', { code: label.exitCode }) : label.text,
    exited: label.exitCode !== null,
    busy: tabs.busy(tab),
    active,
    tooltip:
      count > 1 ? api.i18n.t('terminal.tab.tooltip_panes', { ...tooltipArgs, n: count }) : api.i18n.t('terminal.tab.tooltip', tooltipArgs),
    glyph: tab.root.kind === 'split' ? (tab.root.direction === 'right' ? 'split-right' : 'split-down') : 'terminal',
  };
}
