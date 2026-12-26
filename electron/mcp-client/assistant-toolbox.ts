import { webSearchReady, type AppConfig } from '../../shared/app-config';
import { webSearchTarget } from '../../shared/config/provider-keys';
import type { ToolApprovalRequest } from '../../shared/ipc-api';
import type { ToolSpec } from '../../shared/llm';
import type { WebTabChat } from '../../shared/plugin-api/web-tabs';
import { i18n } from '../../shared/i18n';
import { type McpClientManager, serverIdOfTool } from './mcp-client-manager';
import { raceSignal } from '../../shared/vault-tools';
import { WEB_FETCH_SPEC, WEB_FETCH_TOOL_NAME, WEB_SEARCH_SPEC, WEB_SEARCH_TOOL_NAME, runWebSearch } from '../../packages/web-tools/src/index';
import { type PageReading, WEB_NEEDS_YOU_SPEC, WEB_NEEDS_YOU_TOOL_NAME } from '../web-tabs/page-reading';

/**
 * The approval source of `web_search`. Not a possible MCP server id (those
 * are `[a-z0-9-]`), so "Always allow" can never hit a server by mistake.
 */
export const WEB_SEARCH_SOURCE = 'web_search';

/** The site of a fetched page, as the owner is told it: the host alone, for an address can carry a secret. */
function siteOf(url: unknown): string {
  try {
    return new URL(String(url)).host || 'web';
  } catch {
    return 'web';
  }
}

/** Asks the user about one external call; resolves `true` to run it. `signal` takes the question back. */
export type ApproveToolCall = (request: Omit<ToolApprovalRequest, 'id'>, signal?: AbortSignal) => Promise<boolean>;

/**
 * The assistant's EXTERNAL tool set (milestone 63, ADR-0063): the built-in
 * `web_search` (milestone 79) and `web_fetch` plus the tools of every
 * connected MCP server, each behind its source's approval rule. The one place that turns `tools` config into
 * what a chat call may reach outside the machine.
 */
export class AssistantToolbox {
  constructor(
    private readonly getConfig: () => AppConfig,
    private readonly clients: McpClientManager,
    private readonly approve: ApproveToolCall,
    private readonly pages: Pick<PageReading, 'fetch' | 'askOwner' | 'hasTabs'>,
    private readonly search: typeof runWebSearch = runWebSearch,
  ) {}

  /** `tabs`: a page may open in a tab in this call, for the owner sees its conversation. */
  specs(tabs = false): ToolSpec[] {
    const tools = this.getConfig().tools;
    return [
      // Offered only when it can be asked: a provider without its key
      // would answer every call with the same error.
      ...(webSearchReady(tools.webSearch) ? [WEB_SEARCH_SPEC] : []),
      ...(tools.webFetch.enabled ? [WEB_FETCH_SPEC] : []),
      ...(tools.webFetch.enabled && tabs && this.pages.hasTabs ? [WEB_NEEDS_YOU_SPEC] : []),
      ...this.clients.toolSpecs(),
    ];
  }

  owns(name: string): boolean {
    return (
      name === WEB_SEARCH_TOOL_NAME || name === WEB_FETCH_TOOL_NAME || name === WEB_NEEDS_YOU_TOOL_NAME || serverIdOfTool(name) !== null
    );
  }

  /** The owner's answer; Stop ends the wait and takes the question back. */
  private asked(request: Omit<ToolApprovalRequest, 'id'>, signal: AbortSignal | undefined): Promise<boolean> {
    return raceSignal(signal?.aborted === true ? Promise.resolve(false) : this.approve(request, signal), signal);
  }

  /**
   * Runs one call. `source` names where the text came from, once the call really went out: whatever it answered, a
   * failure too, was written by others (ADR-0152). A refusal of Drey's own names none. `chat`: the conversation a page
   * may open a tab for.
   */
  async runResult(name: string, argsJson: string, signal?: AbortSignal, chat?: WebTabChat): Promise<{ readonly text: string; readonly source?: string }> {
    let source: string | undefined;
    const text = await this.answer(name, argsJson, { signal, chat, sent: (to) => (source = to) });
    return source === undefined ? { text } : { text, source };
  }

  async run(name: string, argsJson: string, signal?: AbortSignal): Promise<string> {
    return (await this.runResult(name, argsJson, signal)).text;
  }

  private async answer(name: string, argsJson: string, { signal, chat, sent }: { readonly signal?: AbortSignal; readonly chat?: WebTabChat; sent(source: string): void }): Promise<string> {
    let args: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(argsJson || '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        args = parsed as Record<string, unknown>;
      }
    } catch {
      return `Error: could not parse arguments for ${name}: ${argsJson}`;
    }
    const tools = this.getConfig().tools;

    if (name === WEB_SEARCH_TOOL_NAME) {
      if (!webSearchReady(tools.webSearch)) {
        return 'Error: web_search is turned off or not set up.';
      }
      if (
        tools.webSearch.approval === 'ask' &&
        !(await this.asked({ source: WEB_SEARCH_SOURCE, sourceName: 'Web search', tool: WEB_SEARCH_TOOL_NAME, args }, signal))
      ) {
        return 'The user declined this call.';
      }
      sent(i18n.t('confirm.foreign_web_search'));
      return this.search(args, webSearchTarget(tools.webSearch), signal);
    }

    if (name === WEB_FETCH_TOOL_NAME || name === WEB_NEEDS_YOU_TOOL_NAME) {
      if (!tools.webFetch.enabled) {
        return 'Error: web_fetch is turned off.';
      }
      if (name === WEB_NEEDS_YOU_TOOL_NAME) {
        // It asks the owner itself, and about a page he let through before.
        sent('web');
        return this.pages.askOwner(chat, signal);
      }
      if (
        tools.webFetch.approval === 'ask' &&
        !(await this.asked({ source: 'web', sourceName: 'Web fetch', tool: WEB_FETCH_TOOL_NAME, args }, signal))
      ) {
        return 'The user declined this call.';
      }
      sent(siteOf(args['url']));
      return this.pages.fetch(args, signal, chat);
    }

    const serverId = serverIdOfTool(name);
    const server = serverId === null ? null : this.clients.server(serverId);
    if (server === null) {
      return `Error: unknown tool ${name}.`;
    }
    if (
      server.approval === 'ask' &&
      !(await this.asked({ source: server.id, sourceName: server.name, tool: this.clients.remoteToolName(name) ?? name, args }, signal))
    ) {
      return 'The user declined this call.';
    }
    sent(server.name);
    return this.clients.call(name, args, signal);
  }
}
