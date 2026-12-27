import TurndownService from 'turndown';
import { TOOL_RESULT_MAX_CHARS, type ToolSpec } from '../../../shared/llm';
import type { PlainResult, SiteRefusal } from '../../../shared/plugin-api/web-tabs';
import { followSites } from './follow-sites';
import type { PdfReader } from '../../../shared/pdf-text';
import { addressesIn, linksOf } from './page-links';
import { pdfPage, type PdfPageRun } from './pdf-page';
import { SiteGate } from './site-gate';

export { defaultLookup, isLocalName, isPrivateAddress } from './address-guard';
export type { AddressLookup } from './address-guard';

export const WEB_FETCH_TOOL_NAME = 'web_fetch';

const DEFAULT_MAX_CHARS = 12_000;
/** Below the limit of every tool result by the room {@link capText}'s own line needs. */
const HARD_MAX_CHARS = TOOL_RESULT_MAX_CHARS - 100;
/** What an answer says around the text of a page. */
const AROUND_ROOM = 2_000;

export const WEB_FETCH_SPEC: ToolSpec = {
  name: WEB_FETCH_TOOL_NAME,
  description:
    'Fetch one web page or text resource by URL (http or https) and return its content as ' +
    'Markdown. Use it to read a page a search result or the owner pointed at. It does not ' +
    'search; it reads exactly the URL given. It refuses addresses of the local network ' +
    'and the machine itself.',
  parameters: {
    type: 'object',
    properties: {
      url: { type: 'string', description: 'Absolute http(s) URL.' },
      maxChars: {
        type: 'number',
        description: 'Cap on returned characters. Default as many as fit into one answer.',
      },
    },
    required: ['url'],
  },
};

export const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** The URL a call may fetch, or the reason it may not. */
export function parseFetchUrl(raw: unknown): URL | { error: string } {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { error: 'url is required' };
  }
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { error: `not a valid URL: ${raw}` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { error: 'only http and https URLs can be fetched' };
  }
  return url;
}

/** HTML to Markdown: scripts, styles and page chrome dropped first. */
export function htmlToMarkdown(html: string): string {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const stripped = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|iframe|template|nav|footer|header|aside|form)\b[\s\S]*?<\/\1>/gi, '');
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  turndown.remove(['script', 'style', 'noscript']);
  const markdown = turndown
    .turndown(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return title !== '' && !markdown.startsWith('# ') ? `# ${title}\n\n${markdown}` : markdown;
}

/** A fetched body as the text the model reads; `null` for a type it cannot use. */
export function renderFetched(contentType: string, body: string): string | null {
  const type = contentType.toLowerCase();
  if (type.includes('html') || (type === '' && /<html[\s>]/i.test(body.slice(0, 2000)))) {
    return htmlToMarkdown(body);
  }
  if (type === '' || type.startsWith('text/') || /json|xml|javascript|yaml|csv/.test(type)) {
    return body.trim();
  }
  return null;
}

/** `most`: what one answer may have where the model's window is known; then a page comes whole up to it. */
function limitOf(maxChars: unknown, most: number | undefined): number {
  const hard = most === undefined ? HARD_MAX_CHARS : Math.max(HARD_MAX_CHARS, most - AROUND_ROOM);
  return typeof maxChars === 'number' && maxChars > 0 ? Math.min(hard, Math.floor(maxChars)) : most === undefined ? DEFAULT_MAX_CHARS : hard;
}

/** A page's marks and the last line of a PDF come on top of its text. */
const pdfChars = (maxChars: unknown, most: number | undefined): number => Math.min(limitOf(maxChars, most), (most ?? HARD_MAX_CHARS) - 1_000);

export function capText(text: string, maxChars: unknown, most?: number): string {
  const limit = limitOf(maxChars, most);
  return text.length > limit
    ? `${text.slice(0, limit)}\n[truncated, ${text.length - limit} more characters]`
    : text;
}

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || value === undefined) {
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  void reader.cancel().catch(() => undefined);
  return Buffer.concat(chunks).subarray(0, MAX_BYTES).toString('utf8');
}

/** One page as plain reading gets it. `lacking`: why a browser may get more; null where it would not. */
export interface FetchedPage {
  readonly text: string;
  readonly lacking: PlainResult | null;
  /** The addresses the page names, its own first; absent where none was read. */
  readonly links?: readonly string[];
  /** The page as it came, and where it was read; absent where it is no HTML. */
  readonly page?: { readonly address: string; readonly html: string };
  /** Why the decision about sites kept a hop closed. */
  readonly refusal?: SiteRefusal;
}

const enough = (text: string): FetchedPage => ({ text, lacking: null });

/** With less text than this a page counts as empty: it only says its name, or that it wants scripts. */
export const LITTLE_TEXT = 200;
/** The page is not there: a browser finds no other. */
const GONE = new Set([404, 410]);

/** The final response as the text the model reads. */
async function pageText(response: Response, current: URL, { maxChars, most }: Pick<FetchRun, 'maxChars' | 'most'>): Promise<FetchedPage> {
  if (!response.ok) {
    return { text: `Error: ${current.href} answered ${response.status} ${response.statusText}`.trim(), lacking: GONE.has(response.status) ? null : 'refused' };
  }
  const type = response.headers.get('content-type') ?? '';
  const body = await readCapped(response);
  const text = renderFetched(type, body);
  if (text === null) {
    return enough(`Error: ${current.href} is not a text resource (${type}).`);
  }
  const isPage = /html/i.test(type);
  const little = isPage && text.replace(/^# .*/, '').trim().length < LITTLE_TEXT;
  return { text: capText(text === '' ? '(empty page)' : text, maxChars, most), lacking: little ? 'no-text' : null, links: [current.href, ...(/<a\s/i.test(body) ? linksOf(body, current.href) : []), ...addressesIn(text)], ...(isPage ? { page: { address: current.href, html: body } } : {}) };
}

/** What one fetch runs with. */
interface FetchRun {
  readonly deadline: AbortSignal;
  readonly fetchFn: typeof fetch;
  readonly sites: SiteGate;
  readonly maxChars: unknown;
  readonly most?: number | undefined;
  /** Absent: the host reads no PDFs. */
  readonly pdf?: PdfPageRun;
}

/** The page behind an address, after what redirects to it. */
async function fetchFollowing(url: URL, run: FetchRun): Promise<FetchedPage> {
  const followed = await followSites(url, { ...run, accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5' });
  if ('error' in followed) {
    return { ...enough(followed.error), ...(followed.refusal === undefined ? {} : { refusal: followed.refusal }) };
  }
  const { response, at } = followed;
  const pdf = response.ok && run.pdf !== undefined ? await pdfPage(response, at, run.pdf) : null;
  return pdf === null ? pageText(response, at, run) : { ...enough(pdf), links: [at.href, ...addressesIn(pdf)] };
}

export interface FetchWith {
  readonly fetchFn?: typeof fetch;
  readonly sites?: SiteGate;
  /** Absent: the host reads no PDFs. */
  readonly pdfs?: PdfReader;
  /** What one answer may have, where the model's window is known. */
  readonly most?: number;
}

/**
 * The built-in `web_fetch` tool (milestone 63, ADR-0063). Failures come
 * back as text so the model can say what went wrong; only an abort throws.
 * Redirects are followed manually (≤ 5 hops) so every hop's address is
 * guarded before anything is fetched from it.
 */
export async function fetchWebPage(
  args: Record<string, unknown>,
  signal?: AbortSignal,
  { fetchFn = fetch, sites = new SiteGate(), pdfs, most }: FetchWith = {},
): Promise<FetchedPage> {
  const url = parseFetchUrl(args['url']);
  if (!(url instanceof URL)) {
    return enough(`Error: ${url.error}`);
  }
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const deadline = signal !== undefined ? AbortSignal.any([signal, timeout]) : timeout;
  const pdf = pdfs === undefined ? {} : { pdf: { reader: pdfs, args, chars: pdfChars(args['maxChars'], most), signal } };
  try {
    return await fetchFollowing(url, { deadline, fetchFn, sites, maxChars: args['maxChars'], most, ...pdf });
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return { text: `Error: could not fetch ${url.href}: ${err instanceof Error ? err.message : String(err)}`, lacking: 'no-answer' };
  }
}

/** {@link fetchWebPage}'s text alone, for a caller that has no other way to a page. */
export async function runWebFetch(args: Record<string, unknown>, signal?: AbortSignal, fetchFn: typeof fetch = fetch, sites: SiteGate = new SiteGate()): Promise<string> {
  return (await fetchWebPage(args, signal, { fetchFn, sites })).text;
}
