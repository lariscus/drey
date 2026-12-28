// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import {
  McpClientServer,
  PROVIDER_PRESETS,
  TOOL_ROUNDS_MAX,
  TOOL_ROUNDS_MIN,
  ToolApprovalMode,
  ToolWriteMode,
  VaultWriteMode,
  WEB_SEARCH_PROVIDERS,
  WebSearchProvider,
  WebSearchProviderInfo,
  mcpServerSlug,
} from '../../../../shared/app-config';
import { searchKeyOf, withSearchKey } from '../../../../shared/config/provider-keys';
import { BlockedSitesState, McpClientServerStatus } from '../../../../shared/ipc-api';
import { visibleLine } from '../../../../shared/visible-text';
import { I18nPipe, I18nService } from '../../i18n';
import { SettingsService } from '../../services/settings.service';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/** `KEY=value` (or `Name: value`) lines as a map; malformed lines are dropped. */
export function parsePairs(text: string, separator: '=' | ':'): Record<string, string> {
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

export function formatPairs(pairs: Record<string, string>, separator: '=' | ':'): string {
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
  imports: [I18nPipe, SettingsCard, SettingsRow],
  // He comes back from the program he edited the list in.
  host: { style: 'display: contents', '(window:focus)': 'refreshBlocked()' }, // i18n-ignore: a style, not text
  templateUrl: './settings-tools.html',
  styleUrls: ['./settings-tools.css'],
})
export class SettingsTools {
  protected readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);

  protected readonly tools = computed(() => this.settings.draft()?.tools ?? null);
  protected readonly status = signal<McpClientServerStatus[]>([]);
  /** Whether the provider in the draft runs a tool loop at all. */
  protected readonly providerHasTools = computed(() => {
    const provider = this.settings.draft()?.llm.provider;
    return provider === undefined || PROVIDER_PRESETS[provider].capabilities.tools;
  });

  protected readonly formatPairs = formatPairs;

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

  protected readonly roundsMin = TOOL_ROUNDS_MIN;
  protected readonly roundsMax = TOOL_ROUNDS_MAX;

  protected setMaxRounds(raw: string): void {
    const value = Math.round(Number(raw));
    if (!Number.isFinite(value)) {
      return;
    }
    this.settings.patchTools(
      (t) => void (t.maxRounds = Math.min(TOOL_ROUNDS_MAX, Math.max(TOOL_ROUNDS_MIN, value))),
    );
  }

  protected setVaultWrite(mode: string): void {
    const write: VaultWriteMode = mode === 'off' || mode === 'auto' ? mode : 'confirm';
    this.settings.patchTools((t) => void (t.vault.write = write));
  }

  protected setTasksEnabled(on: boolean): void {
    this.settings.patchTools((t) => void (t.tasks.enabled = on));
  }

  protected setTemplatesEnabled(on: boolean): void {
    this.settings.patchTools((t) => void (t.templates.enabled = on));
  }

  protected setTemplatesWrite(mode: string): void {
    this.settings.patchTools((t) => void (t.templates.write = this.writeMode(mode)));
  }

  protected readonly searchProviders = WEB_SEARCH_PROVIDERS;

  protected searchNeeds(provider: WebSearchProvider): WebSearchProviderInfo['needs'] {
    return WEB_SEARCH_PROVIDERS.find((entry) => entry.id === provider)?.needs ?? 'nothing';
  }

  /** The selected search provider's key; `''` = it has none. */
  protected readonly searchKey = computed<string>(() => {
    const search = this.tools()?.webSearch;
    return search === undefined ? '' : (searchKeyOf(search) ?? '');
  });

  protected setWebSearchEnabled(on: boolean): void {
    this.settings.patchTools((t) => void (t.webSearch.enabled = on));
  }

  protected setWebSearchProvider(id: string): void {
    const provider = WEB_SEARCH_PROVIDERS.find((entry) => entry.id === id);
    if (provider === undefined) {
      return;
    }
    this.settings.patchTools((t) => void (t.webSearch.provider = provider.id));
  }

  protected setWebSearchKey(key: string): void {
    this.settings.patchTools((t) => void (t.webSearch.apiKeys = withSearchKey(t.webSearch, key.trim())));
  }

  protected setWebSearchUrl(url: string): void {
    this.settings.patchTools((t) => void (t.webSearch.baseUrl = url.trim()));
  }

  protected setWebSearchApproval(mode: string): void {
    this.settings.patchTools((t) => void (t.webSearch.approval = this.approvalMode(mode)));
  }

  protected setWebFetchEnabled(on: boolean): void {
    this.settings.patchTools((t) => void (t.webFetch.enabled = on));
  }

  protected setSearchForms(on: boolean): void {
    this.settings.patchTools((t) => void (t.webFetch.searchForms = on));
  }

  /** What the last press on *Clear* came to. */
  protected readonly tabsCleared = signal<string | null>(null);

  protected async clearWebTabs(): Promise<void> {
    const done = await window.dreyApi?.clearWebTabs?.().catch(() => false);
    this.tabsCleared.set(this.i18n.t(done === true ? 'settings.tools.web_tabs_cleared' : 'settings.tools.web_tabs_off'));
  }

  /** What the list of blocked sites says now; `closed`: it cannot be used, so nothing is read. */
  protected readonly blocked = signal<{ readonly text: string; readonly closed: boolean } | null>(null);

  protected async refreshBlocked(): Promise<void> {
    const state = await window.dreyApi?.getBlockedSites?.().catch(() => null);
    if (state !== undefined && state !== null) {
      this.blocked.set({ text: this.blockedText(state), closed: 'fault' in state });
    }
  }

  protected async openBlockedSites(): Promise<void> {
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

  protected setWebFetchApproval(mode: string): void {
    this.settings.patchTools((t) => void (t.webFetch.approval = this.approvalMode(mode)));
  }

  /** The tools of plugins he chose *Always allow* for (ADR-0204), under the names he read then. */
  protected allowedAbilities(): readonly { readonly key: string; readonly tool: string; readonly plugin: string }[] {
    return Object.entries(this.tools()?.abilities ?? {})
      .map(([key, { tool, plugin }]) => ({ key, tool: visibleLine(tool), plugin: visibleLine(plugin) }))
      .sort((a, b) => a.tool.localeCompare(b.tool));
  }

  protected askAgain(key: string): void {
    this.settings.patchTools((t) => void delete t.abilities[key]);
  }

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

  protected patchServer(id: string, change: (server: McpClientServer) => void): void {
    this.settings.patchTools((t) => {
      const server = t.servers.find((s) => s.id === id);
      if (server) {
        change(server);
      }
    });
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
    this.patchServer(id, (server) => {
      if (kind === server.transport.kind) {
        return;
      }
      server.transport =
        kind === 'http'
          ? { kind: 'http', url: '', headers: {} }
          : { kind: 'stdio', command: '', args: [], env: {} };
    });
  }

  protected setCommand(id: string, command: string): void {
    this.patchServer(id, (server) => {
      if (server.transport.kind === 'stdio') {
        server.transport.command = command.trim();
      }
    });
  }

  protected setArgs(id: string, text: string): void {
    this.patchServer(id, (server) => {
      if (server.transport.kind === 'stdio') {
        server.transport.args = text
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line !== '');
      }
    });
  }

  protected setEnv(id: string, text: string): void {
    this.patchServer(id, (server) => {
      if (server.transport.kind === 'stdio') {
        server.transport.env = parsePairs(text, '=');
      }
    });
  }

  protected setUrl(id: string, url: string): void {
    this.patchServer(id, (server) => {
      if (server.transport.kind === 'http') {
        server.transport.url = url.trim();
      }
    });
  }

  protected setHeaders(id: string, text: string): void {
    this.patchServer(id, (server) => {
      if (server.transport.kind === 'http') {
        server.transport.headers = parsePairs(text, ':');
      }
    });
  }

  protected setServerEnabled(id: string, on: boolean): void {
    this.patchServer(id, (server) => void (server.enabled = on));
  }

  protected argsText(args: readonly string[]): string {
    return args.join('\n');
  }

  protected toolSummary(tools: readonly string[]): string {
    const count = this.i18n.t('settings.tools.server.tools', { n: tools.length });
    return tools.length === 0 ? count : `${count}: ${tools.join(', ')}`;
  }

  protected setServerApproval(id: string, mode: string): void {
    this.patchServer(id, (server) => void (server.approval = this.approvalMode(mode)));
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

  private writeMode(mode: string): ToolWriteMode {
    return mode === 'auto' ? 'auto' : 'confirm';
  }

  private approvalMode(mode: string): ToolApprovalMode {
    return mode === 'allow' ? 'allow' : 'ask';
  }
}
