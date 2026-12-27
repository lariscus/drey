/**
 * The Assistant lists and reads web pages the owner has open himself (ADR-0183). It asks nothing, so the lock is the
 * decision about sites: a tab it closes is neither listed nor counted, and a tab that is gone, moved or closed answers
 * the same way, so that no answer tells which. The text of a page is let through only when the site was open before it
 * was taken, the text itself says that it comes from that address, and the site is open still.
 */
import { randomBytes } from 'node:crypto';
import { capText, htmlToMarkdown, parseFetchUrl } from '../../packages/web-tools/src/index';
import type { ToolSpec } from '../../shared/llm';
import type { OwnTab, OwnTabText, TabRuling, TabsCheck, WebTabChat, WebTabPage } from '../../shared/plugin-api/web-tabs';
import { WEB_TAB_READ_TOOL_NAME, WEB_TABS_LIST_TOOL_NAME } from '../../shared/web-tab-tools';
import type { ReadTabs } from './read-tabs';
import { oneLine, shownAddress } from './shown-page';
import type { WebTabs } from './web-tabs';

export const OWN_TABS_SPECS: readonly ToolSpec[] = [
  {
    name: WEB_TABS_LIST_TOOL_NAME,
    description:
      'List the web pages the owner has open in tabs, each with a name for web_tab_read, its title and its address. Use it only when the question is ' +
      'about a page he has open. The names hold until the next list.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: WEB_TAB_READ_TOOL_NAME,
    description: "Read one web page the owner has open, by its name from web_tabs_list, as Markdown. Read only the tab the question needs. It changes nothing in the owner's tab; web_tab_use does.",
    parameters: {
      type: 'object',
      properties: { tab: { type: 'string', description: 'The name of the tab from web_tabs_list.' }, maxChars: { type: 'number', description: 'Cap on returned characters.' } },
      required: ['tab'],
    },
  },
];

const NO_TAB = 'Error: there is no such tab. List the tabs again if the question still needs one.';
const NOT_STILL = 'Error: the page kept changing while it was read, so nothing of it is here. Say in the answer that this tab was not read.';
/** A page that goes elsewhere while it is read is tried again, this often. */
const TRIES = 3;
const MOST_CHATS = 50;
/** Nobody can have this name (RFC 2606). */
const NO_SITE = 'https://nobody.invalid/';

/** What a call came to. `sent`: something of the owner's tabs is in the text. */
export interface OwnTabsAnswer {
  readonly text: string;
  readonly sent: boolean;
}

export interface OwnTabsDeps {
  readonly check: TabsCheck;
  readonly tabs: Pick<WebTabs, 'reader'>;
  readonly reads: Pick<ReadTabs, 'read'>;
  readonly now?: () => Date;
}

export const refused = (text: string): OwnTabsAnswer => ({ text, sent: false });

export class OwnTabs {
  /** Per conversation the names of its last list. */
  private readonly names = new Map<string, ReadonlyMap<string, string>>();

  constructor(private readonly deps: OwnTabsDeps) {}

  async list(chat: WebTabChat | undefined): Promise<OwnTabsAnswer> {
    if (chat === undefined || this.deps.tabs.reader === null) {
      return refused(NO_TAB);
    }
    const names = new Map<string, string>();
    const lines: string[] = [];
    // About no tab: a list that cannot be used is said also while nothing is open.
    const usable = await this.deps.check(NO_SITE);
    if (isListFault(usable)) {
      return this.withoutList(usable, chat);
    }
    const open: OwnTab[] = [];
    for (const tab of this.deps.tabs.reader.ownTabs()) {
      if ('pass' in (await this.deps.check(tab.url))) {
        open.push(tab);
      }
    }
    for (const tab of open) {
      const name = `tab-${randomBytes(4).toString('hex')}`;
      const title = titleOf(tab);
      names.set(name, tab.id);
      lines.push(`- ${name}: ${title === '' ? '(no title)' : title} (${shownAddress(tab.url).address})`);
    }
    this.keep(chat.chat, names);
    chat.page({ ...EMPTY, state: 'listed', count: lines.length });
    return lines.length === 0 ? refused('The owner has no web page open that can be read.') : { text: `Web pages the owner has open:\n\n${lines.join('\n')}`, sent: true };
  }

  /** The tab a name of this conversation's last list stands for. */
  idOf(name: unknown, chat: WebTabChat | undefined): string | undefined {
    return typeof name === 'string' ? this.names.get(chat?.chat ?? '')?.get(name) : undefined;
  }

  async read(args: Record<string, unknown>, chat: WebTabChat | undefined, most?: number): Promise<OwnTabsAnswer> {
    const { reader } = this.deps.tabs;
    const id = this.idOf(args['tab'], chat);
    if (chat === undefined || reader === null || id === undefined) {
      return refused(await this.unnamed(args['tab'], chat));
    }
    for (let left = TRIES; left > 0; left -= 1) {
      const tab = reader.ownTabs().find((one) => one.id === id);
      const before = tab === undefined ? null : await this.deps.check(tab.url);
      if (before === null || 'refused' in before) {
        return this.closed(before, chat);
      }
      const page = await reader.readOwn(id, before.pass).catch(() => null);
      const after = page === null ? null : await this.deps.check(page.url);
      if (after !== null && 'refused' in after) {
        return this.closed(after, chat);
      }
      if (page !== null && page.url === before.pass.url) {
        this.deps.reads.read(chat.chat, page.url);
        return { text: this.textOf(page, { maxChars: args['maxChars'], most }, chat), sent: true };
      }
    }
    chat.page({ ...EMPTY, state: 'failed' });
    return refused(NOT_STILL);
  }

  /** The model named no tab of its list: perhaps an address, and a closed one answers as such everywhere. */
  async unnamed(tab: unknown, chat: WebTabChat | undefined): Promise<string> {
    const url = parseFetchUrl(tab);
    const ruling = chat === undefined || !(url instanceof URL) ? null : await this.deps.check(url.href);
    return ruling !== null && 'refused' in ruling && ruling.why === 'blocked' ? `Error: ${ruling.refused}` : NO_TAB;
  }

  closed(ruling: TabRuling | null, chat: WebTabChat): OwnTabsAnswer {
    if (isListFault(ruling)) {
      return this.withoutList(ruling, chat);
    }
    chat.page({ ...EMPTY, state: 'failed' });
    return refused(NO_TAB);
  }

  private withoutList(ruling: ListRefusal, chat: WebTabChat): OwnTabsAnswer {
    chat.page({ ...EMPTY, state: 'no-list', ...(ruling.line === undefined ? {} : { line: ruling.line }) });
    return refused(`Error: ${ruling.refused}`);
  }

  private textOf(page: OwnTabText, { maxChars, most }: { readonly maxChars: unknown; readonly most: number | undefined }, chat: WebTabChat): string {
    const title = titleOf(page);
    const body = htmlToMarkdown(page.html);
    const { site, address } = shownAddress(page.url);
    const lines = body.split('\n').filter((line) => line.trim() !== '').length;
    chat.page({ ...EMPTY, site, title, state: 'read', at: (this.deps.now?.() ?? new Date()).toISOString(), lines });
    return `The owner's tab ${address}\n\n${title === '' || body.startsWith('# ') ? '' : `# ${title}\n\n`}${capText(body === '' ? '(no text)' : body, maxChars, most)}`;
  }

  private keep(chat: string, names: ReadonlyMap<string, string>): void {
    this.names.delete(chat);
    this.names.set(chat, names);
    if (this.names.size > MOST_CHATS) {
      this.names.delete(this.names.keys().next().value!);
    }
  }
}

/** What the chat keeps of one of his tabs: never its address, which can say more than the site. */
export const EMPTY: Pick<WebTabPage, 'own' | 'site' | 'address' | 'title'> = { own: true, site: '', address: '', title: '' };

type ListRefusal = Extract<TabRuling, { readonly refused: string }>;
const isListFault = (ruling: TabRuling | null): ruling is ListRefusal => ruling !== null && 'refused' in ruling && ruling.why === 'list';

/** The browser says a page without a title by its address, and that can hold a key. */
export function titleOf({ title, url }: Pick<OwnTab, 'title' | 'url'>): string {
  const said = oneLine(title);
  const { host, pathname, search } = new URL(url);
  const isAddress = /^[a-z]+:\/\//i.test(said) || said === host || said.startsWith(`${host}/`) || (search !== '' && said.includes(`${pathname}${search}`));
  return isAddress ? '' : said;
}
