import { describe, expect, it } from 'vitest';
import type { PdfReader, PdfWindow } from '../../../shared/pdf-text';
import { SiteGate } from './site-gate';
import { fetchWebPage } from './web-fetch';

const URL_OF_PAPER = 'https://papers.example/a.pdf';
const sites = new SiteGate({ lookup: async () => [{ address: '93.184.216.34' }] });

/** `web_fetch` of a server that answers `body` with `headers`; `read`: the bytes and windows the reader got. */
function fetching(body: BodyInit, headers: Record<string, string>, status = 200) {
  const read: { bytes: string; window: PdfWindow }[] = [];
  const reader: PdfReader = {
    read: async (source, window) => {
      read.push({ bytes: Buffer.from(typeof source === 'function' ? ((await source()) ?? []) : source).toString(), window });
      return { kind: 'pages', count: 9, read: [{ page: window.from, lines: ['the text'] }] };
    },
  };
  const answer = (args: Record<string, unknown> = {}, pdfs: PdfReader | undefined = reader): Promise<string> =>
    fetchWebPage({ url: URL_OF_PAPER, ...args }, undefined, { fetchFn: (async () => new Response(body, { status, headers })) as typeof fetch, sites, pdfs }).then(({ text }) => text);
  return { answer, read };
}

describe('web_fetch of a PDF', () => {
  it('answers the text of its pages, from the page asked for', async () => {
    const { answer, read } = fetching('%PDF-1.7 bytes', { 'content-type': 'application/pdf; charset=binary' });
    expect(await answer({ startPage: 4, startLine: 1 })).toBe(`[page 4]\nthe text\n[${URL_OF_PAPER}: page 4 of 9. Continue with startPage=5.]`);
    expect(read).toEqual([{ bytes: '%PDF-1.7 bytes', window: { from: 4, pages: 50, chars: 12_000 } }]);
  });

  it('knows one that a server only calls a file, by its name', async () => {
    expect(await fetching('x', { 'content-type': 'application/octet-stream' }).answer()).toContain('the text');
    expect(await fetching('x', { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="ticket.pdf"' }).answer({ url: 'https://a.example/get?id=1' })).toContain('the text');
    expect(await fetching('x', { 'content-type': 'application/octet-stream' }).answer({ url: 'https://a.example/tool.exe' })).toContain('is not a text resource');
    expect(await fetching('<html><body>Please sign in</body></html>', { 'content-type': 'text/html' }).answer()).toContain('Please sign in');
  });

  it('opens none that is too large, that was refused, or on a host that reads none', async () => {
    const large = fetching('x', { 'content-type': 'application/pdf', 'content-length': String(26 * 1024 * 1024) });
    expect(await large.answer()).toBe(`Error: ${URL_OF_PAPER} is a PDF larger than 25 MB and is not opened.`);
    const grows = fetching(new Uint8Array(26 * 1024 * 1024), { 'content-type': 'application/pdf' });
    expect(await grows.answer()).toContain('larger than 25 MB');
    const refused = fetching('x', { 'content-type': 'application/pdf' }, 403);
    expect(await refused.answer()).toContain('answered 403');
    expect([...large.read, ...grows.read, ...refused.read]).toEqual([]);
    expect((await fetchWebPage({ url: URL_OF_PAPER }, undefined, { fetchFn: (async () => new Response('x', { headers: { 'content-type': 'application/pdf' } })) as typeof fetch, sites })).text).toContain('is not a text resource');
  });
});
