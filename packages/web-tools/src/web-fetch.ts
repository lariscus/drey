import TurndownService from 'turndown';
import { TOOL_RESULT_MAX_CHARS, type ToolSpec } from '../../../shared/llm';
import type { PlainResult, SiteRefusal } from '../../../shared/plugin-api/web-tabs';
import { fetchBound } from './bound-fetch';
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
        description: `Cap on returned characters (default ${DEFAULT_MAX_CHARS}, max ${HARD_MAX_CHARS}).`,
      },
    },
    required: ['url'],
  },
};

const FETCH_TIMEOUT_MS = 20_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** A manual redirect loop follows at most this many hops before giving up. */
const MAX_REDIRECTS = 5;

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

const limitOf = (maxChars: unknown): number => (typeof maxChars === 'number' && maxChars > 0 ? Math.min(HARD_MAX_CHARS, Math.floor(maxChars)) : DEFAULT_MAX_CHARS);

export function capText(text: string, maxChars: unknown): string {
  const limit = limitOf(maxChars);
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
  /** Why the decision about sites kept a hop closed. */
  readonly refusal?: SiteRefusal;
}

const enough = (text: string): FetchedPage => ({ text, lacking: null });

/** With less text than this a page counts as empty: it only says its name, or that it wants scripts. */
export const LITTLE_TEXT = 200;
/** The page is not there: a browser finds no other. */
const GONE = new Set([404, 410]);

/** One hop's answer: the next URL to follow, an error text, or `null` when it is no redirect. */
function nextHop(response: Response, current: URL, origin: URL, redirects: number): URL | string | null {
  const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
  if (location === null) {
    return null;
  }
  if (redirects >= MAX_REDIRECTS) {
    return `Error: too many redirects from ${origin.href}.`;
  }
  let next: URL;
  try {
    next = new URL(location, current);
  } catch {
    return `Error: ${current.href} redirected to an invalid URL.`;
  }
  return next.protocol === 'http:' || next.protocol === 'https:' ? next : `Error: the redirect to ${location} is not an http(s) URL — nothing was fetched.`;
}

/** The final response as the text the model reads. */
async function pageText(response: Response, current: URL, maxChars: unknown): Promise<FetchedPage> {
  if (!response.ok) {
    return { text: `Error: ${current.href} answered ${response.status} ${response.statusText}`.trim(), lacking: GONE.has(response.status) ? null : 'refused' };
  }
  const type = response.headers.get('content-type') ?? '';
  const body = await readCapped(response);
  const text = renderFetched(type, body);
  if (text === null) {
    return enough(`Error: ${current.href} is not a text resource (${type}).`);
  }
  const little = /html/i.test(type) && text.replace(/^# .*/, '').trim().length < LITTLE_TEXT;
  return { text: capText(text === '' ? '(empty page)' : text, maxChars), lacking: little ? 'no-text' : null, links: [current.href, ...(/<a\s/i.test(body) ? linksOf(body, current.href) : []), ...addressesIn(text)] };
}

/** What one fetch runs with. */
interface FetchRun {
  readonly deadline: AbortSignal;
  readonly fetchFn: typeof fetch;
  readonly sites: SiteGate;
  readonly maxChars: unknown;
  /** Absent: the host reads no PDFs. */
  readonly pdf?: PdfPageRun;
}

/** The redirect loop: every hop's address is guarded before anything is fetched from it, and the hop connects to that address. */
async function fetchFollowing(url: URL, run: FetchRun): Promise<FetchedPage> {
  const { deadline, fetchFn, sites, maxChars } = run;
  let current = url;
  for (let redirects = 0; ; redirects++) {
    const ruling = await sites.check(current.href);
    if ('refused' in ruling) {
      return { ...enough(`Error: ${ruling.refused}`), refusal: ruling };
    }
    const init: RequestInit = {
      redirect: 'manual',
      headers: { Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5', 'User-Agent': 'Drey' },
      signal: deadline,
    };
    const response = await fetchBound(fetchFn, ruling.pass, init);
    const hop = nextHop(response, current, url, redirects);
    if (hop === null) {
      const pdf = response.ok && run.pdf !== undefined ? await pdfPage(response, current, run.pdf) : null;
      if (pdf !== null) {
        return { ...enough(pdf), links: [current.href, ...addressesIn(pdf)] };
      }
      return pageText(response, current, maxChars);
    }
    if (typeof hop === 'string') {
      return enough(hop);
    }
    current = hop;
  }
}

export interface FetchWith {
  readonly fetchFn?: typeof fetch;
  readonly sites?: SiteGate;
  /** Absent: the host reads no PDFs. */
  readonly pdfs?: PdfReader;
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
  { fetchFn = fetch, sites = new SiteGate(), pdfs }: FetchWith = {},
): Promise<FetchedPage> {
  const url = parseFetchUrl(args['url']);
  if (!(url instanceof URL)) {
    return enough(`Error: ${url.error}`);
  }
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const deadline = signal !== undefined ? AbortSignal.any([signal, timeout]) : timeout;
  // A page's marks and the last line come on top of the text.
  const pdf = pdfs === undefined ? {} : { pdf: { reader: pdfs, args, chars: Math.min(limitOf(args['maxChars']), HARD_MAX_CHARS - 1_000), signal } };
  try {
    return await fetchFollowing(url, { deadline, fetchFn, sites, maxChars: args['maxChars'], ...pdf });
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
