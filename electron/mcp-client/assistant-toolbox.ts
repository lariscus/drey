import { webSearchReady, type AppConfig } from '../../shared/app-config';
import { webSearchTarget } from '../../shared/config/provider-keys';
import type { ToolApprovalRequest } from '../../shared/ipc-api';
import type { ToolAnswer, ToolSpec } from '../../shared/llm';
import type { WebTabChat } from '../../shared/plugin-api/web-tabs';
import { i18n } from '../../shared/i18n';
import { type McpClientManager, serverIdOfTool } from './mcp-client-manager';
import type { LookSession } from '../../shared/pictures';
import { OWN_TABS_SOURCE, raceSignal } from '../../shared/vault-tools';
import { WEB_PICTURE_TOOL_NAME } from '../../shared/web-picture-tool';
import { readsOwnTabs, WEB_PAGE_OPEN_TOOL_NAME, WEB_PAGE_USE_TOOL_NAME, WEB_TAB_USE_TOOL_NAME, WEB_TABS_LIST_TOOL_NAME } from '../../shared/web-tab-tools';
import { WEB_FETCH_SPEC, WEB_FETCH_TOOL_NAME, WEB_SEARCH_SPEC, WEB_SEARCH_TOOL_NAME, parseFetchUrl, runWebSearch, withPdf } from '../../packages/web-tools/src/index';
import type { KnownAddresses } from '../web-tabs/known-addresses';
import { OWN_TABS_SPECS, type OwnTabs } from '../web-tabs/own-tabs';
import { OWN_TABS_USE_SPEC, type OwnTabsUse } from '../web-tabs/own-tabs-use';
import type { ReadTabs } from '../web-tabs/read-tabs';
import { PAGE_TOOLS_SPECS } from '../web-tabs/page-tools';
import { WEB_PICTURE_SPEC, type WebPictures } from '../web-tabs/web-pictures';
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

/** What the model hears where an address is none it may open. */
const NOT_KNOWN =
  "Error: this conversation read one of the owner's own tabs. Since then web_fetch opens only an address from a search result, a link on a page it opened, for which the owner is asked, or an " +
  'address the owner wrote, exactly as it stands there. This one is none of them, so nothing was opened. Search for the page, or ask the owner for its address.';

/** The tools of *Web fetch*. */
const PAGE_TOOLS: ReadonlySet<string> = new Set([WEB_FETCH_TOOL_NAME, WEB_NEEDS_YOU_TOOL_NAME, WEB_PAGE_OPEN_TOOL_NAME, WEB_PAGE_USE_TOOL_NAME]);

/** The pages of the web a call may reach: those it opens, and those the owner has open. */
export interface WebPages {
  readonly pages: Pick<PageReading, 'fetch' | 'open' | 'use' | 'askOwner' | 'hasTabs'>;
  readonly own: Pick<OwnTabs, 'list' | 'read'>;
  readonly use: Pick<OwnTabsUse, 'use'>;
  readonly reads: Pick<ReadTabs, 'begin' | 'answered' | 'bring'>;
  readonly known: Pick<KnownAddresses, 'addFound' | 'standing'>;
  readonly pictures: Pick<WebPictures, 'find' | 'show' | 'fetched'>;
}

/** The call one tool runs in. `foreign`: what the conversation read from others, and one of the owner's own tabs among it. */
interface ToolCall {
  readonly signal?: AbortSignal;
  readonly chat?: WebTabChat;
  readonly foreign?: readonly string[];
  /** The model may be shown pictures. */
  readonly look?: LookSession;
  /** How many characters one answer may have, where the model's window is known. */
  readonly resultChars?: number;
}

/** Asks the user about one external call; resolves `true` to run it. `signal` takes the question back. */
/** `Error:` is what makes a step's row say that the call did not happen. */
const DECLINED = 'Error: the user declined this call.';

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
    readonly web: WebPages,
    private readonly search: typeof runWebSearch = runWebSearch,
    /** Whether the running turn may use a tool server. */
    private readonly mayCall: (serverId: string) => boolean = () => true,
  ) {}

  /**
   * `tabs`: a page may open in a tab in this call, for the owner sees its conversation. `ownTabs`: his own tabs may be
   * read too, for the caller keeps the mark that says so.
   */
  specs(tabs = false, ownTabs = false): ToolSpec[] {
    const inTabs = tabs && this.web.pages.hasTabs;
    const tools = this.getConfig().tools;
    return [
      // Offered only when it can be asked: a provider without its key
      // would answer every call with the same error.
      ...(webSearchReady(tools.webSearch) ? [WEB_SEARCH_SPEC] : []),
      ...(tools.webFetch.enabled ? [withPdf(WEB_FETCH_SPEC), ...(tabs ? [WEB_PICTURE_SPEC] : [])] : []),
      ...(tools.webFetch.enabled && inTabs ? [WEB_NEEDS_YOU_SPEC, ...PAGE_TOOLS_SPECS, ...(ownTabs ? [...OWN_TABS_SPECS, OWN_TABS_USE_SPEC] : [])] : []),
      ...this.clients.toolSpecs().filter(({ name }) => this.mayCall(serverIdOfTool(name) ?? '')),
    ];
  }

  owns(name: string): boolean {
    return (
      name === WEB_SEARCH_TOOL_NAME || PAGE_TOOLS.has(name) || name === WEB_PICTURE_TOOL_NAME || readsOwnTabs(name) || serverIdOfTool(name) !== null
    );
  }

  /** The owner's answer; Stop ends the wait and takes the question back. */
  private asked(request: Omit<ToolApprovalRequest, 'id'>, signal: AbortSignal | undefined): Promise<boolean> {
    return raceSignal(this.approve(request, signal), signal);
  }

  /**
   * Runs one call. `source` names where the text came from, once the call really went out: whatever it answered, a
   * failure too, was written by others (ADR-0152). A refusal of Drey's own names none. `chat`: the conversation a page
   * may open a tab for. `foreign`: what the conversation read from others before.
   */
  async runResult(name: string, argsJson: string, call: ToolCall = {}): Promise<Exclude<ToolAnswer, string> & { readonly source?: string }> {
    let source: string | undefined;
    const answer = await this.answer(name, argsJson, { ...call, sent: (to) => (source = to) });
    return { ...(typeof answer === 'string' ? { text: answer } : answer), ...(source === undefined ? {} : { source }) };
  }

  async run(name: string, argsJson: string, signal?: AbortSignal): Promise<string> {
    return (await this.runResult(name, argsJson, { signal })).text;
  }

  /** Another tool brought text of the owner's tabs into the conversation. */
  tabsBrought(chat: string): void {
    this.web.reads.bring(chat);
  }

  private async answer(name: string, argsJson: string, { signal, chat, foreign = [], look, resultChars, sent }: ToolCall & { sent(source: string): void }): Promise<ToolAnswer> {
    const readTabs = foreign.includes(OWN_TABS_SOURCE);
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
        return DECLINED;
      }
      sent(i18n.t('confirm.foreign_web_search'));
      const { text, found } = await this.search(args, webSearchTarget(tools.webSearch), signal);
      if (chat !== undefined) {
        this.web.known.addFound(chat.chat, found);
      }
      return text;
    }

    if (readsOwnTabs(name)) {
      if (!tools.webFetch.enabled) {
        return 'Error: web_fetch is turned off.';
      }
      if (chat !== undefined) {
        this.web.reads.begin(chat.chat, { marked: readTabs, brought: chat.broughtTabs?.() === true });
      }
      const answer = name === WEB_TABS_LIST_TOOL_NAME ? this.web.own.list(chat) : name === WEB_TAB_USE_TOOL_NAME ? this.web.use.use(args, chat, signal, resultChars) : this.web.own.read(args, chat, resultChars);
      const { text, sent: hasOwn } = await answer;
      if (hasOwn) {
        this.web.reads.answered(chat?.chat ?? '');
        sent(OWN_TABS_SOURCE);
      }
      return text;
    }

    if (PAGE_TOOLS.has(name)) {
      if (!tools.webFetch.enabled) {
        return 'Error: web_fetch is turned off.';
      }
      if (name === WEB_NEEDS_YOU_TOOL_NAME) {
        // It asks the owner itself, and about a page he let through before.
        sent('web');
        return this.web.pages.askOwner(chat, signal, resultChars);
      }
      if (name === WEB_PAGE_USE_TOOL_NAME) {
        // The question stands beside the page. Once the conversation read a tab of his, there is always one.
        sent('web');
        return this.web.pages.use(args, { chat, signal, searches: tools.webFetch.searchForms && !readTabs, most: resultChars });
      }
      const url = parseFetchUrl(args['url']);
      const standing = !readTabs || !(url instanceof URL) ? 'open' : chat === undefined ? 'unknown' : this.web.known.standing(chat.chat, url.href, chat.typed());
      if (standing === 'unknown') {
        return NOT_KNOWN;
      }
      if (
        (standing === 'linked' || tools.webFetch.approval === 'ask') &&
        !(await this.asked({ source: 'web', sourceName: 'Web fetch', tool: name, args, ...(standing === 'linked' ? { once: true, opens: String(url) } : {}) }, signal))
      ) {
        return DECLINED;
      }
      sent(siteOf(args['url']));
      const opened = standing === 'linked' ? { ...args, url: String(url) } : args;
      return name === WEB_PAGE_OPEN_TOOL_NAME ? this.web.pages.open(opened, signal, chat, resultChars) : this.web.pages.fetch(opened, signal, chat, resultChars);
    }

    if (name === WEB_PICTURE_TOOL_NAME) {
      return tools.webFetch.enabled ? this.picture(args, { signal, chat, look, sent }, readTabs) : 'Error: web_fetch is turned off.';
    }

    const serverId = serverIdOfTool(name);
    const server = serverId === null ? null : this.clients.server(serverId);
    if (server === null || !this.mayCall(server.id)) {
      return `Error: unknown tool ${name}.`;
    }
    if (
      (server.approval === 'ask' || readTabs) &&
      !(await this.asked({ source: server.id, sourceName: server.name, tool: this.clients.remoteToolName(name) ?? name, args, ...(readTabs ? { once: true, foreign } : {}) }, signal))
    ) {
      return DECLINED;
    }
    sent(server.name);
    return this.clients.call(name, args, signal, resultChars);
  }

  /** A picture of an opened page. The rules are those of a page: after one of the owner's own tabs was read, a picture that only a page names is asked for. */
  private async picture(args: Record<string, unknown>, { signal, chat, look, sent }: ToolCall & { sent(source: string): void }, readTabs: boolean): Promise<ToolAnswer> {
    if (chat === undefined) {
      return 'Error: a picture is taken only from a page this conversation opened.';
    }
    const found = this.web.pictures.find(chat.chat, args);
    if (typeof found === 'string') {
      return found;
    }
    const { address } = found.picture;
    const linked = readTabs && this.web.known.standing(chat.chat, address, chat.typed()) !== 'open';
    if (
      (linked || this.getConfig().tools.webFetch.approval === 'ask') &&
      !(await this.asked({ source: 'web', sourceName: 'Web fetch', tool: WEB_PICTURE_TOOL_NAME, args: { url: address }, ...(linked ? { once: true, opens: address } : {}) }, signal))
    ) {
      return DECLINED;
    }
    sent(siteOf(found.page.address));
    return this.web.pictures.show(chat.chat, found, { look, signal });
  }
}
