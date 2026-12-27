/**
 * How the Assistant gets the text of one page (ADR-0177): plainly first, and where that brings an error, a refusal or
 * almost no text, in a tab. The program says here what was read, from where and when; no word of it comes from the page
 * or from the model. Everything a page says goes to the model as text from others (ADR-0152).
 */
import { capText, fetchWebPage, htmlToMarkdown, linksOf, LITTLE_TEXT, parseFetchUrl, type FetchedPage, type SiteGate } from '../../packages/web-tools/src/index';
import type { ToolSpec } from '../../shared/llm';
import type { PdfReader } from '../../shared/pdf-text';
import type { PlainResult, SitePass, SitesCheck, WebTabChat, WebTabPage, WebTabRead, WebTabUse } from '../../shared/plugin-api/web-tabs';
import { failureWords } from './failure-words';
import type { KnownAddresses } from './known-addresses';
import type { OpenedPages } from './opened-pages';
import { controlsWords, didWords, useOf } from './page-tools';
import { oneLine, shownAddress } from './shown-page';
import { UnaskedCount } from './unasked-searches';
import type { WebTabs } from './web-tabs';

export const WEB_NEEDS_YOU_TOOL_NAME = 'web_needs_you';

export const WEB_NEEDS_YOU_SPEC: ToolSpec = {
  name: WEB_NEEDS_YOU_TOOL_NAME,
  description:
    'Ask the owner to do something in the web page that web_fetch opened in a tab last, and wait until it is done. Use it only when the text of that page ' +
    'shows that it wants a person first: a cookie choice, an unusual check, a sign-in. The page is read again afterwards and returned as Markdown.',
  parameters: { type: 'object', properties: {} },
};

const NO_PLUGIN =
  'The page may show more in a browser. Drey can open it in a tab when the "Web browser" plugin is on (Settings → Plugins). Tell the owner so if the page matters.';

const NO_PAGE = 'Error: no page of this conversation stands in a tab. Open one first.';

interface Asked {
  readonly chat: WebTabChat;
  readonly pass: SitePass | null;
  readonly plain?: PlainResult;
  readonly args?: Record<string, unknown>;
  readonly via?: 'open' | 'use';
  readonly use?: WebTabUse;
  /** What one answer may have, where the model's window is known. */
  readonly most?: number | undefined;
}

export interface PageReadingDeps {
  readonly check: SitesCheck;
  readonly tabs: Pick<WebTabs, 'reader'>;
  readonly plain: (args: Record<string, unknown>, signal?: AbortSignal, most?: number) => Promise<FetchedPage>;
  /** Hears of every address a page names. */
  readonly known: Pick<KnownAddresses, 'addLinked'>;
  /** Hears of every page the Assistant opened, for its pictures. */
  readonly opened: Pick<OpenedPages, 'add'>;
  readonly now?: () => Date;
}

export class PageReading {
  private readonly now: () => Date;
  private readonly unasked = new UnaskedCount();

  constructor(private readonly deps: PageReadingDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  /** Whether the model may ask for the owner in a page. */
  get hasTabs(): boolean {
    return this.deps.tabs.reader !== null;
  }

  /** Without `chat` nobody watches, so there is no tab: a comment thread, a review, another program. */
  async fetch(args: Record<string, unknown>, signal: AbortSignal | undefined, chat?: WebTabChat, most?: number): Promise<string> {
    const plain = await this.deps.plain(args, signal, most);
    if (chat !== undefined) {
      this.deps.known.addLinked(chat.chat, plain.links ?? []);
      if (plain.page !== undefined) {
        this.deps.opened.add(chat.chat, plain.page, args['url']);
      }
      if (plain.refusal?.why === 'list') {
        const { line } = plain.refusal;
        chat.page({ site: '', address: '', title: '', state: 'no-list', ...(line === undefined ? {} : { line }) });
      }
    }
    if (plain.lacking === null || chat === undefined) {
      return plain.text;
    }
    const url = parseFetchUrl(args['url']);
    const ruling = await this.deps.check(url instanceof URL ? url.href : '');
    if ('refused' in ruling) {
      return `Error: ${ruling.refused}`;
    }
    if (this.deps.tabs.reader === null) {
      return `${plain.text}\n\n${NO_PLUGIN}`;
    }
    const read = await this.inTab({ chat, pass: ruling.pass, plain: plain.lacking, args, most }, signal);
    return read ?? plain.text;
  }

  /** The model says that it cannot go on in the page it read last. */
  async askOwner(chat: WebTabChat | undefined, signal: AbortSignal | undefined, most?: number): Promise<string> {
    const read = chat === undefined ? null : await this.inTab({ chat, pass: null, most }, signal);
    return read ?? NO_PAGE;
  }

  /** Opens a page to work with it, also where plain reading would do. */
  async open(args: Record<string, unknown>, signal: AbortSignal | undefined, chat?: WebTabChat, most?: number): Promise<string> {
    const url = parseFetchUrl(args['url']);
    const ruling = url instanceof URL ? await this.deps.check(url.href) : { refused: url.error };
    if ('refused' in ruling) {
      return `Error: ${ruling.refused}`;
    }
    return (chat === undefined ? null : await this.inTab({ chat, pass: ruling.pass, via: 'open', args, most }, signal)) ?? `Error: ${NO_PLUGIN}`;
  }

  /** `searches`: a search form may go out without a question. */
  async use(args: Record<string, unknown>, { chat, signal, searches, most }: { readonly most?: number | undefined; readonly chat?: WebTabChat; readonly signal?: AbortSignal; readonly searches: boolean }): Promise<string> {
    const use = useOf(args);
    if (typeof use === 'string') {
      return use;
    }
    const read = chat === undefined ? null : await this.inTab({ chat, pass: null, via: 'use', use: { ...use, free: searches ? this.unasked.for(chat) : null }, most }, signal);
    return read ?? NO_PAGE;
  }

  /** Null: there is no tab to read in. */
  private async inTab(asked: Asked, signal = new AbortController().signal): Promise<string | null> {
    const { chat, pass, plain, args = {}, via, use, most } = asked;
    const { reader } = this.deps.tabs;
    let page: WebTabPage = { ...(pass === null ? { site: '', address: '' } : shownAddress(pass.url)), title: '', state: 'opened', ...(plain === undefined ? {} : { plain }), ...(via === undefined ? {} : { via }) };
    const tell = (change: Partial<WebTabPage>): void => {
      page = { ...page, ...change };
      chat.page(page);
    };
    const read = await reader?.read(
      {
        chat: chat.chat,
        pass,
        ...(use === undefined ? {} : { use }),
        // Also where he was asked for: the model goes on working with what stands there then.
        ...(plain === undefined ? { controls: true } : {}),
        opened: ({ url, title }) => tell({ ...shownAddress(url), title: oneLine(title) }),
        waits: (need) => (need === null ? page.state === 'waiting' && tell({ state: 'opened' }) : tell({ state: 'waiting', need })),
      },
      signal,
    );
    if (read === undefined || read.kind === 'no-tab') {
      return null;
    }
    return read.kind === 'page' ? this.textOf(read, chat, { url: args['url'], maxChars: args['maxChars'], most }, tell) : this.withoutText(read, page.address, tell);
  }

  private withoutText(read: Exclude<WebTabRead, { kind: 'page' | 'no-tab' }>, address: string, tell: (change: Partial<WebTabPage>) => void): string {
    tell({ state: read.kind });
    if (read.kind === 'failed') {
      return `Error: ${address} did not load in a tab either: ${failureWords(read.reason)} Say in the answer that this page was not read.`;
    }
    if (read.kind === 'denied') {
      return 'Error: the owner said no. Nothing was typed and nothing was pressed. Do not try it again unless he asks, and say so in the answer.';
    }
    const did = { skipped: 'went on without this page', stopped: 'stopped the reading of this page', closed: 'closed the tab with this page' }[read.kind];
    return `Error: the owner ${did}. Do not open ${address} again in this answer, and say in it that this page was not read.`;
  }

  /** The site is asked for again here: a page can have gone elsewhere since it was opened. */
  private async textOf(read: Extract<WebTabRead, { kind: 'page' }>, { chat }: WebTabChat, asked: { readonly url: unknown; readonly maxChars: unknown; readonly most: number | undefined }, tell: (change: Partial<WebTabPage>) => void): Promise<string> {
    const { did, controls = [] } = read;
    if (did !== undefined) {
      tell({ did: { filled: did.filled, ...(did.pressed === undefined ? {} : { pressed: did.pressed }) } });
    }
    const ruling = await this.deps.check(read.url);
    if ('refused' in ruling) {
      tell({ state: 'failed' });
      return `Error: ${ruling.refused}`;
    }
    this.deps.known.addLinked(chat, [new URL(read.url).href, ...linksOf(read.html, read.url)]);
    this.deps.opened.add(chat, { address: read.url, html: read.html }, asked.url);
    const title = oneLine(read.title);
    const where = shownAddress(read.url);
    const body = htmlToMarkdown(read.html);
    const at = this.now().toISOString();
    const done = did === undefined ? '' : `${didWords(did)}\n\n`;
    // What a page says to a form is often one sentence.
    const enough = did === undefined ? LITTLE_TEXT : 1;
    if (controls.every(({ kind }) => kind === 'button') && body.replace(/^# .*/, '').trim().length < enough) {
      tell({ ...where, title, state: 'thin' });
      return `${done}Error: almost no text came from ${where.address}, in a tab either. Do not use the page as a source, and say in the answer that it could not be read. All it says: ${capText(body === '' ? '(nothing)' : body, LITTLE_TEXT)}`;
    }
    const text = body.startsWith('# ') || title === '' ? body : `# ${title}\n\n${body}`;
    tell({ ...where, title, state: 'read', at, lines: text.split('\n').filter((line) => line.trim() !== '').length });
    const parts = [`Read in a tab: ${where.address}`, controlsWords(controls), capText(text, asked.maxChars, asked.most)];
    return done + parts.filter((part) => part !== '').join('\n\n'); // it can have led elsewhere than the model asked
  }
}

/** Plain reading over the one decision about sites; a PDF is read by `pdfs`. */
export const plainReading = (sites: SiteGate, pdfs?: PdfReader): PageReadingDeps['plain'] => (args, signal, most) => fetchWebPage(args, signal, { sites, ...(most === undefined ? {} : { most }), ...(pdfs === undefined ? {} : { pdfs }) });
