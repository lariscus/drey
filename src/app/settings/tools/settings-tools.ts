// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import {
  McpClientServer,
  PROVIDER_PRESETS,
  TOOL_ROUNDS_MAX,
  TOOL_ROUNDS_MIN,
  ToolApprovalMode,
  ToolsConfig,
  WEB_SEARCH_PROVIDERS,
  WebSearchProvider,
  mcpServerSlug,
} from '../../../../shared/app-config';
import { searchKeyOf, withSearchKey } from '../../../../shared/config/provider-keys';
import { BlockedSitesState, McpClientServerStatus } from '../../../../shared/ipc-api';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, type SettingsRowData } from '../settings-card/settings-card';

/** `KEY=value` (or `Name: value`) lines as a map; malformed lines are dropped. */
function parsePairs(text: string, separator: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const cut = line.indexOf(separator);
    const key = cut > 0 ? line.slice(0, cut).trim() : '';
    if (key !== '') {
      out[key] = line.slice(cut + 1).trim();
    }
  }
  return out;
}

function formatPairs(pairs: Record<string, string>, separator: '=' | ':'): string {
  return Object.entries(pairs)
    .map(([key, value]) => (separator === '=' ? `${key}=${value}` : `${key}: ${value}`))
    .join('\n');
}

/**
 * "Assistant tools" settings category (milestone 63, ADR-0063): what the
 * built-in assistant may call -- one switch per tool group, the write rule
 * of the writing groups, and the external sources (web search, web fetch,
 * MCP servers) with their approval rule.
 *
 * Pure view over the self-saving draft; with each save main connects /
 * drops the servers to match.
 */
@Component({
  selector: 'app-settings-tools',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard],
  // He comes back from the program he edited the list in.
  host: { style: 'display: contents', '(window:focus)': 'refreshBlocked()' }, // i18n-ignore: a style, not text
  templateUrl: './settings-tools.html',
  styleUrls: ['./settings-tools.css'],
})
export class SettingsTools {
  protected readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);
  private readonly t = this.i18n.facade.t;

  protected readonly tools = computed(() => this.settings.draft()?.tools ?? null);
  protected readonly status = signal<McpClientServerStatus[]>([]);
  /** Whether the provider in the draft runs a tool loop at all. */
  protected readonly providerHasTools = computed(() => {
    const provider = this.settings.draft()?.llm.provider;
    return provider === undefined || PROVIDER_PRESETS[provider].capabilities.tools;
  });

  protected readonly formatPairs = formatPairs;
  protected readonly parsePairs = parsePairs;

  constructor() {
    void this.refreshBlocked();
    // The status follows the SAVED config; connecting takes a moment, so
    // look again shortly after every save.
    effect((onCleanup) => {
      this.settings.config();
      void this.refreshStatus();
      const timer = setTimeout(() => void this.refreshStatus(), 2500);
      onCleanup(() => clearTimeout(timer));
    });
  }

  protected statusOf(id: string): McpClientServerStatus | null {
    return this.status().find((s) => s.id === id) ?? null;
  }

  /**
   * Ids of the servers added since this pane opened. Such a server's id
   * still follows its name (`setName`).
   */
  private readonly added = new Set<string>();

  /** No command / web address yet: nothing main could connect to. */
  protected isIncomplete(server: McpClientServer): boolean {
    return server.transport.kind === 'http'
      ? server.transport.url === ''
      : server.transport.command === '';
  }

  /** Whether the draft differs from what main is connected to. */
  protected isUnsaved(server: McpClientServer): boolean {
    const saved = this.settings.config()?.tools.servers.find((s) => s.id === server.id);
    return saved === undefined || JSON.stringify(saved) !== JSON.stringify(server);
  }

  protected readonly toolRows = computed<readonly SettingsRowData[]>(() => {
    const tools = this.tools();
    return tools === null ? [] : [
      {
        key: 'tools.rounds', id: 'tools-max-rounds', label: this.t('settings.tools.rounds'),
        description: this.t('settings.tools.rounds_hint'),
        number: { value: tools.maxRounds, min: TOOL_ROUNDS_MIN, max: TOOL_ROUNDS_MAX, onChange: (raw) => this.patch((t) => (t.maxRounds = Math.min(TOOL_ROUNDS_MAX, Math.max(TOOL_ROUNDS_MIN, Math.round(raw))))) },
      },
      {
        key: 'tools.tasks', id: 'tools-tasks', label: this.t('settings.tools.tasks'),
        description: this.t('settings.tools.tasks_hint'),
        toggle: { value: tools.tasks.enabled, onChange: (on) => this.patch((t) => (t.tasks.enabled = on)) },
      },
    ];
  });

  protected readonly webRows = computed<readonly SettingsRowData[]>(() => {
    const tools = this.tools();
    return tools === null ? [] : [...this.searchRows(tools), ...this.fetchRows(tools)];
  });

  private searchRows({ webSearch }: ToolsConfig): readonly SettingsRowData[] {
    const disabled = !webSearch.enabled;
    const needs = WEB_SEARCH_PROVIDERS.find(({ id }) => id === webSearch.provider)?.needs;
    const key = searchKeyOf(webSearch) ?? '';
    const keyRow: SettingsRowData = {
      id: 'tools-search-key', sub: true, label: this.t('settings.tools.api_key'),
      lines: [key === '' ? { text: this.t('settings.tools.need_key'), status: 'error' } : { text: this.t('settings.tools.key_stored') }],
      text: { value: key, type: 'password', disabled, onChange: (typed) => this.patch((t) => (t.webSearch.apiKeys = withSearchKey(t.webSearch, typed.trim()))) },
    };
    const addressRow: SettingsRowData = {
      id: 'tools-search-url', sub: true, label: this.t('settings.tools.instance_address'),
      lines: [webSearch.baseUrl === '' ? { text: this.t('settings.tools.need_address'), status: 'error' } : { text: this.t('settings.tools.searxng_hint') }],
      text: { value: webSearch.baseUrl, mono: true, disabled, onChange: (url) => this.patch((t) => (t.webSearch.baseUrl = url.trim())) },
    };
    return [
      {
        key: 'tools.web-search', id: 'tools-web-search', label: this.t('settings.tools.web_search'),
        description: this.t('settings.tools.web_search_hint'),
        toggle: { value: webSearch.enabled, onChange: (on) => this.patch((t) => (t.webSearch.enabled = on)) },
      },
      {
        id: 'tools-search-provider', sub: true, label: this.t('settings.tools.search_provider'),
        description: webSearch.provider === 'duckduckgo' ? this.t('settings.tools.ddg_hint') : '',
        select: {
          value: webSearch.provider, disabled,
          options: WEB_SEARCH_PROVIDERS.map(({ id, label }) => ({ value: id, label })),
          onChange: (id) => this.patch((t) => (t.webSearch.provider = id as WebSearchProvider)),
        },
      },
      ...(needs === 'key' ? [keyRow] : needs === 'url' ? [addressRow] : []),
      this.approvalRow('webSearch', 'tools-search-approval', this.t('settings.tools.before_search')),
    ];
  }

  private fetchRows({ webFetch }: ToolsConfig): readonly SettingsRowData[] {
    const blocked = this.blocked();
    return [
      {
        key: 'tools.web-fetch', id: 'tools-web-fetch', label: this.t('settings.tools.web_fetch'),
        description: this.t('settings.tools.web_fetch_hint'),
        toggle: { value: webFetch.enabled, onChange: (on) => this.patch((t) => (t.webFetch.enabled = on)) },
      },
      this.approvalRow('webFetch', 'tools-web-approval', this.t('settings.tools.before_page')),
      {
        key: 'tools.search-forms', id: 'tools-search-forms', sub: true, label: this.t('settings.tools.search_forms'),
        description: this.t('settings.tools.search_forms_hint'),
        toggle: { value: webFetch.searchForms, disabled: !webFetch.enabled, onChange: (on) => this.patch((t) => (t.webFetch.searchForms = on)) },
      },
      {
        key: 'tools.web-tabs', id: 'tools-web-tabs-clear', sub: true, label: this.t('settings.tools.web_tabs'),
        description: this.tabsCleared() ?? this.t('settings.tools.web_tabs_hint'),
        buttons: [{ id: 'tools-web-tabs-clear', label: this.t('settings.tools.web_tabs_clear'), onClick: () => void this.clearWebTabs() }],
      },
      {
        key: 'tools.blocked-sites', id: 'tools-blocked-sites', label: this.t('settings.tools.blocked_sites'),
        lines: blocked === null ? [] : [{ text: blocked.text, status: blocked.closed ? 'error' : undefined, role: 'status' }],
        buttons: [{ id: 'tools-blocked-sites', label: this.t('settings.tools.blocked_sites_open'), onClick: () => void this.openBlockedSites() }],
      },
    ];
  }

  private approvalRow(group: 'webSearch' | 'webFetch', id: string, label: string): SettingsRowData {
    const { approval, enabled } = this.tools()![group];
    return {
      id, sub: true, label,
      select: {
        value: approval, disabled: !enabled,
        options: [{ value: 'ask', label: this.t('settings.tools.ask_every') }, { value: 'allow', label: this.t('settings.tools.allow') }],
        onChange: (mode) => this.patch((t) => (t[group].approval = this.approvalMode(mode))),
      },
    };
  }

  private patch(change: (tools: ToolsConfig) => unknown): void {
    this.settings.patchTools((tools) => void change(tools));
  }

  /** What the last press on *Clear* came to. */
  private readonly tabsCleared = signal<string | null>(null);

  private async clearWebTabs(): Promise<void> {
    const done = await window.dreyApi?.clearWebTabs?.().catch(() => false);
    this.tabsCleared.set(this.i18n.t(done === true ? 'settings.tools.web_tabs_cleared' : 'settings.tools.web_tabs_off'));
  }

  /** What the list of blocked sites says now; `closed`: it cannot be used, so nothing is read. */
  private readonly blocked = signal<{ readonly text: string; readonly closed: boolean } | null>(null);

  protected async refreshBlocked(): Promise<void> {
    const state = await window.dreyApi?.getBlockedSites?.().catch(() => null);
    if (state !== undefined && state !== null) {
      this.blocked.set({ text: this.blockedText(state), closed: 'fault' in state });
    }
  }

  private async openBlockedSites(): Promise<void> {
    if ((await window.dreyApi?.openBlockedSites?.().catch(() => false)) === true) {
      await this.refreshBlocked();
    } else {
      this.blocked.set({ text: this.i18n.t('settings.tools.blocked_sites_not_opened'), closed: true });
    }
  }

  private blockedText(state: BlockedSitesState): string {
    if (!('fault' in state)) {
      return this.i18n.t('settings.tools.blocked_sites_count', { count: state.count });
    }
    return state.fault === 'line'
      ? this.i18n.t('settings.tools.blocked_sites_line', { line: state.line, text: state.text })
      : this.i18n.t(state.fault === 'gone' ? 'settings.tools.blocked_sites_gone' : 'settings.tools.blocked_sites_unreadable');
  }

  /** The tools of plugins he chose *Always allow* for (ADR-0204), under the names he read then. */
  protected readonly allowedRows = computed<readonly SettingsRowData[]>(() =>
    Object.entries(this.tools()?.abilities ?? {})
      .map(([key, { tool, plugin }]) => ({ key, label: visibleLine(tool), description: visibleLine(plugin) }))
      .sort((a, b) => a.label.localeCompare(b.label))
      .map(({ key, label, description }, at) => ({
        id: `tools-ability-${at}`, label, description,
        buttons: [{ id: `tools-ability-${at}`, label: this.t('settings.tools.ability_ask'), onClick: () => this.patch((t) => delete t.abilities[key]) }],
      })),
  );

  protected addServer(): void {
    this.settings.patchTools((t) => {
      const id = this.uniqueId('server', t.servers, null);
      this.added.add(id);
      t.servers.push({
        id,
        name: 'New server', // i18n-ignore: the stored default name of a new server
        enabled: true,
        approval: 'ask',
        transport: { kind: 'stdio', command: '', args: [], env: {} },
      });
    });
  }

  protected removeServer(id: string): void {
    this.settings.patchTools((t) => {
      t.servers = t.servers.filter((s) => s.id !== id);
    });
  }

  protected patchServer(id: string, change: Partial<McpClientServer>): void {
    this.patch((t) => Object.assign(t.servers.find((s) => s.id === id) ?? {}, change));
  }

  /**
   * The id is the tool prefix the model sees. It follows the name while
   * the server is new (added since the pane opened -- a new server is
   * saved at once, so "not saved yet" no longer tells), then stays: a
   * later rename must not change tool names recorded in existing chats.
   */
  protected setName(id: string, name: string): void {
    const fresh = this.added.has(id);
    this.settings.patchTools((t) => {
      const server = t.servers.find((s) => s.id === id);
      if (!server) {
        return;
      }
      server.name = name;
      if (fresh) {
        server.id = this.uniqueId(mcpServerSlug(name) || 'server', t.servers, server);
        this.added.delete(id);
        this.added.add(server.id);
      }
    });
  }

  protected setKind(id: string, kind: string): void {
    this.patchServer(id, { transport: kind === 'http' ? { kind: 'http', url: '', headers: {} } : { kind: 'stdio', command: '', args: [], env: {} } });
  }

  protected patchTransport({ id, transport }: McpClientServer, change: object): void {
    this.patchServer(id, { transport: { ...transport, ...change } });
  }

  protected argsOf(text: string): string[] {
    return text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  }

  protected toolSummary(tools: readonly string[]): string {
    const count = this.i18n.t('settings.tools.server.tools', { n: tools.length });
    return tools.length === 0 ? count : `${count}: ${tools.join(', ')}`;
  }

  protected async reconnect(id: string): Promise<void> {
    const next = await window.dreyApi?.reconnectToolServer?.(id);
    if (next) {
      this.status.set(next);
    }
  }

  private async refreshStatus(): Promise<void> {
    const next = await window.dreyApi?.getToolsStatus?.();
    if (next) {
      this.status.set(next);
    }
  }

  private uniqueId(base: string, servers: readonly McpClientServer[], self: McpClientServer | null): string {
    const taken = new Set(servers.filter((s) => s !== self).map((s) => s.id));
    let id = base;
    for (let n = 2; taken.has(id); n++) {
      id = `${base}-${n}`;
    }
    return id;
  }

  protected approvalMode(mode: string): ToolApprovalMode {
    return mode === 'allow' ? 'allow' : 'ask';
  }
}
