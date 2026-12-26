import TurndownService from 'turndown';
import { TOOL_RESULT_MAX_CHARS, type ToolSpec } from '../../../shared/llm';
import { checkAddress, defaultLookup, type AddressLookup } from './address-guard';
import { fetchBound } from './bound-fetch';
import type { PdfReader } from '../../../shared/pdf-text';
import { pdfPage, type PdfPageRun } from './pdf-page';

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
async function pageText(response: Response, current: URL, maxChars: unknown): Promise<string> {
  if (!response.ok) {
    return `Error: ${current.href} answered ${response.status} ${response.statusText}`.trim();
  }
  const text = renderFetched(response.headers.get('content-type') ?? '', await readCapped(response));
  if (text === null) {
    return `Error: ${current.href} is not a text resource (${response.headers.get('content-type')}).`;
  }
  return capText(text === '' ? '(empty page)' : text, maxChars);
}

/** What one fetch runs with. */
interface FetchRun {
  readonly deadline: AbortSignal;
  readonly fetchFn: typeof fetch;
  readonly lookup: AddressLookup;
  readonly maxChars: unknown;
  /** Absent: the host reads no PDFs. */
  readonly pdf?: PdfPageRun;
}

/** The redirect loop: every hop's address is guarded before anything is fetched from it, and the hop connects to that address. */
async function fetchFollowing(url: URL, run: FetchRun): Promise<string> {
  const { deadline, fetchFn, lookup, maxChars } = run;
  let current = url;
  for (let redirects = 0; ; redirects++) {
    const checked = await checkAddress(current, lookup);
    if ('refused' in checked) {
      return `Error: ${checked.refused}`;
    }
    const init: RequestInit = {
      redirect: 'manual',
      headers: { Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5', 'User-Agent': 'Drey' },
      signal: deadline,
    };
    const response = await fetchBound(fetchFn, current, init, checked.addresses);
    const hop = nextHop(response, current, url, redirects);
    if (hop === null) {
      const pdf = response.ok && run.pdf !== undefined ? await pdfPage(response, current, run.pdf) : null;
      if (pdf !== null) {
        return pdf;
      }
      return pageText(response, current, maxChars);
    }
    if (typeof hop === 'string') {
      return hop;
    }
    current = hop;
  }
}

/**
 * The built-in `web_fetch` tool (milestone 63, ADR-0063). Failures come
 * back as text so the model can say what went wrong; only an abort throws.
 * Redirects are followed manually (≤ 5 hops) so every hop's address is
 * guarded before anything is fetched from it.
 */
export async function runWebFetch(
  args: Record<string, unknown>,
  signal?: AbortSignal,
  fetchFn: typeof fetch = fetch,
  lookup: AddressLookup = defaultLookup,
): Promise<string> {
  return runWebFetchBy(args, signal, { fetchFn, lookup });
}

/** {@link runWebFetch} of a host that reads PDFs too, where it hands in `pdfs`. */
export async function runWebFetchBy(
  args: Record<string, unknown>,
  signal: AbortSignal | undefined,
  { fetchFn = fetch, lookup = defaultLookup, pdfs }: { readonly fetchFn?: typeof fetch; readonly lookup?: AddressLookup; readonly pdfs?: PdfReader },
): Promise<string> {
  const url = parseFetchUrl(args['url']);
  if (!(url instanceof URL)) {
    return `Error: ${url.error}`;
  }
  const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const deadline = signal !== undefined ? AbortSignal.any([signal, timeout]) : timeout;
  // A page's marks and the last line come on top of the text.
  const pdf = pdfs === undefined ? {} : { pdf: { reader: pdfs, args, chars: Math.min(limitOf(args['maxChars']), HARD_MAX_CHARS - 1_000), signal } };
  try {
    return await fetchFollowing(url, { deadline, fetchFn, lookup, maxChars: args['maxChars'], ...pdf });
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    return `Error: could not fetch ${url.href}: ${err instanceof Error ? err.message : String(err)}`;
  }
}
