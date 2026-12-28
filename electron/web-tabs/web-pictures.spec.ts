import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBlockedSites, SiteGate } from '../../packages/web-tools/src/index';
import { DEFAULT_APP_CONFIG } from '../../shared/app-config';
import type { ChatAttachment } from '../../shared/llm';
import { LookRoom, type LookSession, type MadePicture, type PictureMade } from '../../shared/pictures';
import type { WebTabChat } from '../../shared/plugin-api/web-tabs';
import { OWN_TABS_SOURCE } from '../../shared/vault-tools';
import { AssistantToolbox, type McpClientManager } from '../mcp-client';
import { KnownAddresses } from './known-addresses';
import { OpenedPages } from './opened-pages';
import { PageReading, plainReading } from './page-reading';
import { WebPictures } from './web-pictures';

/** A picture of the web is taken only from a page the conversation opened, under the rules of the page (ADR-0190). */
const PAGE = 'https://fjord.example/thisted';
const PICTURE = 'https://cdn.example/harbour.jpg?w=1600';
const HTML = `<html><body><h1>Thisted harbour at the end of the day, seen from the pier</h1><p>${'The boats come in one after the other. '.repeat(20)}</p><img src="${PICTURE}" alt="The harbour"><img src="https://bank.example/logo.png"><footer>Photo: M. Holm. Licence: CC BY 4.0</footer></body></html>`;
const config = structuredClone(DEFAULT_APP_CONFIG);
const chat: WebTabChat = { chat: 'chats/a.md', page: () => undefined, typed: () => [] };
let reached: string[];
let asked: { tool: string; opens?: string }[];
let agrees: boolean;
let shown: MadePicture[];
let made: PictureMade;
let pictures: WebPictures;
let box: AssistantToolbox;

const picture = (mark: number): MadePicture => ({ attachment: { kind: 'image', mediaType: 'image/jpeg', base64: Buffer.from([mark]).toString('base64') } as ChatAttachment & { base64: string }, width: 800, height: 600, hash: String(mark).repeat(32) }) as MadePicture;
const sees = (kind: 'sees' | 'blind' = 'sees'): LookSession => ({ model: 'm1', sight: async () => ({ kind }), room: new LookRoom() }) as unknown as LookSession;
const run = (name: string, args: object, call: object = {}) => box.runResult(name, JSON.stringify(args), { chat, look: sees(), ...call });
const look = (args: object = { page: PAGE, picture: PICTURE }, call: object = {}) => run('web_picture', args, call);
const open = () => run('web_fetch', { url: PAGE });

beforeEach(() => {
  Object.assign(config.tools.webFetch, { enabled: true, approval: 'allow' });
  [reached, asked, shown, agrees] = [[], [], [], false];
  made = { kind: 'made', picture: picture(1) };
  vi.stubGlobal('fetch', async (input: string | URL) => {
    reached.push(String(input));
    return String(input) === PAGE ? new Response(HTML, { headers: { 'content-type': 'text/html' } }) : new Response(new Uint8Array([9]));
  });
  const list = parseBlockedSites('bank.example');
  const sites = new SiteGate({ lookup: async () => [{ address: '93.184.216.34' }], blocked: async () => list });
  const [known, opened] = [new KnownAddresses(), new OpenedPages()];
  const pages = new PageReading({ check: (address) => sites.check(address), tabs: { reader: null }, plain: plainReading(sites, { read: async () => null as never }), known, opened });
  const own = { list: async () => ({ text: '', sent: false }), read: async () => ({ text: '', sent: false }) };
  const maker = { kept: async (source: () => Promise<Uint8Array | null>) => (await source(), made), picture: async () => ({ kind: 'made' as const, picture: picture(2) }), pages: async () => ({ kind: 'failed' as const, fault: 'no-picture' as const }), show: (one: MadePicture) => void shown.push(one) };
  pictures = new WebPictures({ sites, opened, maker, now: () => new Date('2026-12-27T10:00:00Z') });
  box = new AssistantToolbox(() => config, { toolSpecs: () => [] } as unknown as McpClientManager, async (request) => (asked.push(request), agrees), { pages, own, use: { use: async () => ({ text: '', sent: false }) }, reads: { begin: () => undefined, answered: () => undefined, bring: () => undefined }, known, pictures });
});
afterEach(() => vi.unstubAllGlobals());

describe('a picture of a page', () => {
  it('is fetched and shown with what the page says about it, as text from its site', async () => {
    await open();
    const { text, pictures: sent, source } = await look();
    expect(sent).toEqual([picture(2).attachment]);
    expect(source).toBe('fjord.example');
    expect(text).toContain('Photo: M. Holm. Licence: CC BY 4.0');
    expect(text.split('\n').at(-1)).toBe(`[picture ${'2'.repeat(32)} of web:cdn.example/harbour.jpg]`);
    expect(text).not.toContain('w=1600');
  });

  it('is not fetched where the chat did not open its page, or the page does not show it', async () => {
    expect((await look()).text).toMatch(/^Error: this conversation did not open that page/);
    await open();
    expect((await look(undefined, { chat: { ...chat, chat: 'chats/b.md' } })).text).toMatch(/^Error: this conversation did not open/);
    expect((await look({ page: PAGE, picture: 'https://cdn.example/harbour.jpg?w=1600&secret=4812' })).text).toMatch(/^Error: that picture does not stand on/);
    expect(reached).toEqual([PAGE]);
  });

  it('is listed with the others when none is named, and nothing is fetched', async () => {
    await open();
    expect((await look({ page: `${PAGE}#top` })).text).toBe(`2 pictures on ${PAGE}:\n${PICTURE} (The harbour)\nhttps://bank.example/logo.png`);
    expect(reached).toEqual([PAGE]);
  });

  it('of a site on his list stays there, also when an open page shows it', async () => {
    await open();
    expect((await look({ page: PAGE, picture: 'https://bank.example/logo.png' })).text).toMatch(/^Error: /);
    expect(reached).toEqual([PAGE]);
  });

  it('is asked for after one of his own tabs was read, with its address, and once', async () => {
    await open();
    const after = { foreign: [OWN_TABS_SOURCE] };
    expect((await look(undefined, after)).text).toBe('Error: the user declined this call.');
    expect(asked).toMatchObject([{ tool: 'web_picture', opens: PICTURE, once: true }]);
    expect(reached).toEqual([PAGE]);
    agrees = true;
    expect((await look(undefined, after)).pictures).toHaveLength(1);
  });

  it('is asked for where he wants to be asked for every page, and not offered where pages are off', async () => {
    await open();
    config.tools.webFetch.approval = 'ask';
    expect((await look()).text).toBe('Error: the user declined this call.');
    config.tools.webFetch.enabled = false;
    expect((await look()).text).toBe('Error: web_fetch is turned off.');
    expect(box.specs(true).map(({ name }) => name)).not.toContain('web_picture');
    config.tools.webFetch.enabled = true;
    expect([box.specs(true), box.specs()].map((specs) => specs.some(({ name }) => name === 'web_picture'))).toEqual([true, false]);
  });

  it('is fetched for a model that sees none, which hears that it was not shown', async () => {
    await open();
    const answer = await look(undefined, { look: sees('blind') });
    expect(answer.pictures).toBeUndefined();
    expect(answer.text).toMatch(/^Not shown to you: m1 cannot see pictures\./);
    expect(pictures.fetched(chat.chat, { page: PAGE, picture: PICTURE })).not.toBeNull();
  });

  it('that cannot be opened is said, and gives its room back', async () => {
    await open();
    made = { kind: 'failed', fault: 'no-picture' };
    const session = sees();
    for (let turn = 0; turn < 20; turn++) {
      expect((await look(undefined, { look: session })).text).toBe('Error: the picture could not be opened: it is no PNG, JPEG, GIF or WebP, or it is damaged.');
    }
  });
});

describe('a fetched picture for a note', () => {
  const fetched = () => pictures.fetched(chat.chat, { page: PAGE, picture: PICTURE });

  it('is there only after it was fetched, and the window sees the very one that is kept', async () => {
    await open();
    expect(fetched()).toBeNull();
    await look();
    expect(fetched()).toMatchObject({ page: PAGE, ext: 'jpg', at: new Date('2026-12-27T10:00:00Z') });
    expect([...fetched()!.bytes]).toEqual([1]);
    expect(fetched()!.show()).toBe(`drey-asset://web/looked/${'1'.repeat(32)}/cdn.example/harbour.jpg`);
    expect(shown).toEqual([picture(1)]);
  });

  it('knows the very words of its page, and no part of one', async () => {
    await open();
    await look();
    expect(['M. Holm', 'CC BY 4.0', 'CC  BY 4.0', 'CC BY-SA 4.0', 'M. Hol', 'Public domain', ' '].map((words) => fetched()!.says(words))).toEqual([true, true, true, false, false, false, false]);
  });
});
