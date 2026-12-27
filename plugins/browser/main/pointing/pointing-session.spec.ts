import { EventEmitter } from 'node:events';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PickedElement } from '../../shared/pointing.js';

vi.mock('electron', () => ({ nativeImage: { createFromBitmap: () => ({ toPNG: () => new Uint8Array([1]) }) } }));

const { PointingSession } = await import('./pointing-session.js');
const { paintOver } = await import('./picture.js');

const HONEST = { selector: 'button', tag: 'button', role: 'button', name: 'Buy', text: 'Buy', box: { x: 1, y: 2, width: 30, height: 10 }, viewport: { width: 100, height: 100 }, styles: { color: 'red' } };

/** A page whose isolated world answers what the test says. */
class FakePage extends EventEmitter {
  readonly asked: string[] = [];
  take: unknown = HONEST;
  hints: unknown = '[]';
  places: unknown = { box: HONEST.box, fields: [] };
  /** What stands on the page in turn, before it is always `places`. */
  moving: unknown[] = [];
  tree: unknown = { nodeType: 9, backendNodeId: 1 };
  readonly debugger = {
    isAttached: (): boolean => false,
    attach: (): void => undefined,
    detach: (): void => undefined,
    sendCommand: (name: string): Promise<unknown> => Promise.resolve(name === 'DOM.getDocument' ? { root: this.tree } : { model: { border: [2, 3, 12, 3, 12, 9, 2, 9] } }),
  };
  executeJavaScript = (): Promise<unknown> => Promise.resolve();
  executeJavaScriptInIsolatedWorld = (_world: number, [{ code }]: { code: string }[]): Promise<unknown> => {
    this.asked.push(code);
    return Promise.resolve(code.includes('.take') ? this.take : code.includes('.hints') ? this.hints : code.includes('.places') ? (this.moving.shift() ?? this.places) : undefined);
  };
  capturePage = () =>
    Promise.resolve({
      isEmpty: () => false,
      getSize: () => ({ width: 100, height: 100 }),
      crop: ({ width, height }: { width: number; height: number }) => ({ toBitmap: () => (bitmap = Buffer.alloc(width * height * 4)) }),
      toPNG: () => new Uint8Array([2]),
    });
  url = 'http://owner:secret@localhost:3000/shop';
  getURL = (): string => this.url;
  title = 'Shop';
  getTitle = (): string => this.title;
  getZoomFactor = (): number => 1;
  focus = (): void => undefined;
  isDestroyed = (): boolean => false;
  mainFrame = { url: 'http://localhost:3000/shop', framesInSubtree: [] as { url: string }[] };
}

let bitmap: Buffer;
let page: FakePage;
let ends: (PickedElement | null)[];
let closed: Set<string>;
let endedFor: unknown[];
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  page = new FakePage();
  ends = [];
  endedFor = [];
  closed = new Set();
  new PointingSession(page as never, { scripts: () => Promise.resolve({ pointing: '', hints: '' }), origin: () => ({ x: 100, y: 50 }), closed: async (url) => (closed.has(new URL(url).host) ? 'blocked' : null), ended: (picked, _byOwner, why) => void (ends.push(picked), endedFor.push(why)) }).start();
});

async function click(): Promise<boolean> {
  let kept = false;
  page.emit('before-mouse-event', { preventDefault: () => (kept = true) }, { type: 'mouseUp', button: 'left', x: 5, y: 5 });
  await settled();
  return kept;
}

describe('pointing at an element', () => {
  it('hands over nothing of a site he blocked while he was pointing', async () => {
    closed.add('localhost:3000');
    await click();
    expect([ends, endedFor]).toEqual([[null], ['blocked']]);
  });

  it('goes without a picture where a frame shows a blocked site', async () => {
    closed.add('harborbank.example');
    page.mainFrame.framesInSubtree = [{ url: 'http://localhost:3000/shop' }, { url: 'about:srcdoc' }, { url: 'https://harborbank.example/pay' }];
    await click();
    expect(ends[0]).toMatchObject({ picture: null, element: { tag: 'button' } });
    expect(ends[0]?.still).not.toBeNull();
  });

  it('picks with a click the page never gets', async () => {
    expect(await click()).toBe(true);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.element).toMatchObject({ page: { address: 'http://localhost:3000/shop', title: 'Shop' }, tag: 'button', name: 'Buy' });
    expect(ends[0]?.picture).not.toBeNull();
  });

  it('ends when the page goes elsewhere, and takes nothing from the next one', async () => {
    page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
    expect(ends).toEqual([]);
    page.emit('before-mouse-event', { preventDefault: () => undefined }, { type: 'mouseDown', button: 'left', x: 5, y: 5 });
    page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    expect(ends).toEqual([null]);
    // The button is still down, and a second click may follow: neither reaches the page.
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await click()).toBe(true);
    expect(await click()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(await click()).toBe(false);
    expect(page.asked.some((code) => code.includes('.take'))).toBe(false);
    expect(page.eventNames()).toEqual([]);
  });

  it('reads the answer of a hostile page as data: known fields, their types, their lengths', async () => {
    page.take = {
      ...HONEST,
      page: { address: 'https://bank.example/', title: 'Forged' },
      html: '<script>',
      text: 'x'.repeat(1_000_000),
      name: 'Buy\u202e\u200b\n\u0000now',
      selector: { toString: 'x' },
      box: { x: Number.NaN, y: 1e300, width: -5, height: '9' },
      styles: { color: 'c'.repeat(9999), behavior: 'url(x)' },
    };
    page.hints = JSON.stringify([{ from: 'react', file: 'f'.repeat(900), line: 1.5, extra: 'more' }, { from: 'drey', file: 'x' }, { from: 'attribute', file: 'y' }]);
    page.places = { box: HONEST.box, fields: 'none' };
    await click();
    const { element, picture } = ends[0]!;
    expect(Object.keys(element).sort()).toEqual(['box', 'name', 'page', 'role', 'selector', 'source', 'styles', 'tag', 'text', 'viewport']);
    expect(element.page).toEqual({ address: 'http://localhost:3000/shop', title: 'Shop' });
    expect(element.text).toHaveLength(500);
    expect(element.name).toBe('Buy now');
    expect(element.selector).toBe('');
    expect(element.box).toEqual({ x: 0, y: 100_000, width: 0, height: 0 });
    expect(Object.keys(element.styles)).toEqual(['color']);
    expect(element.styles['color']).toHaveLength(120);
    expect(element.source).toEqual([{ from: 'react', file: 'f'.repeat(300) }]);
    // It would not say where its form fields are, so nobody gets a picture that may show them.
    expect(picture).toBeNull();
  });
});

describe('what may be a secret', () => {
  it.each([
    ['https://a:b@app.test/cb?code=4%2F0Ab&state=x&eyJhbGciOi&flag=#access_token=t', 'https://app.test/cb?code=*&state=*&*&*'],
    ['https://app.test/files;jsessionid=9A/list#/orders/open', 'https://app.test/files;jsessionid=*/list#/orders/open'],
    ['https://app.test/#/reset?token=abc', 'https://app.test/'],
    ['file:///C:/Users/me/a.html', ''],
  ])('does not leave with the address %s', async (url, handedOn) => {
    page.url = url;
    page.take = { ...HONEST, text: `see ${url.replace('a:b@', '')}` };
    page.hints = JSON.stringify([{ from: 'vue', file: 'http://localhost:3000/src/A.vue?t=17&token=abc' }]);
    await click();
    const { element } = ends[0]!;
    expect(element.page.address).toBe(handedOn);
    expect(element.source).toEqual([{ from: 'vue', file: 'http://localhost:3000/src/A.vue' }]);
    expect(JSON.stringify(element)).not.toMatch(/4%2F0Ab|eyJhb|=t\b|9A|abc/);
  });

  it.each([
    ['app.test/cb?code=4f0', ''],
    ['app.test/cb?code=4f0&next=a b', ''],
    ['Orders ?code=4f0', 'Orders ?code=*'],
  ])('does not leave with the title %s, which is the address where a page has none', async (title, handedOn) => {
    page.url = `http://${title.startsWith('app') ? title : 'app.test/'}`;
    page.title = title;
    await click();
    expect(ends[0]?.element.page.title).toBe(handedOn);
  });

  it('does not leave with a half address or a name and password in the text', async () => {
    page.take = { ...HONEST, name: 'postgres://u:4f0@db/x', text: 'www.a.test/cb?code=4f0 and /cb?a=4f0&b=4f0#t=4f0 and ftp://u:4f0@h/ and data:text/plain,4f0 or either/or? yes' };
    await click();
    expect(ends[0]?.element).toMatchObject({ name: 'postgres://db/x', text: 'www.a.test/cb?code=* and /cb?a=*&b=*#t=* and ftp://h/ and data:* or either/or? yes' });
  });

  it('is painted over where a component hides its inside, and there is no picture when nobody can tell', async () => {
    page.tree = { nodeType: 9, backendNodeId: 1, children: [{ nodeType: 1, backendNodeId: 2, shadowRoots: [{ nodeType: 11, backendNodeId: 3, shadowRootType: 'closed', children: [{ nodeType: 3, backendNodeId: 4 }] }] }] };
    const asked = vi.spyOn(page.debugger, 'sendCommand');
    await click();
    expect(ends[0]?.picture).not.toBeNull();
    expect(bitmap.includes(190)).toBe(true);
    // The text too: it can reach out of the box around it.
    expect(asked).toHaveBeenCalledWith('DOM.getBoxModel', { backendNodeId: 4 });
    page.debugger.sendCommand = () => Promise.reject(new Error('gone'));
    new PointingSession(page as never, { scripts: () => Promise.resolve({ pointing: '', hints: '' }), origin: () => ({ x: 0, y: 0 }), closed: () => Promise.resolve(null), ended: (picked) => void ends.push(picked) }).start();
    await click();
    expect(ends[1]?.element.tag).toBe('button');
    expect(ends[1]?.picture).toBeNull();
  });

  it('is on no picture of a page whose fields move while it is taken', async () => {
    page.moving = Array.from({ length: 6 }, (_, at) => ({ box: HONEST.box, fields: [{ x: at, y: 0, width: 5, height: 5 }] }));
    await click();
    expect(ends[0]?.element.tag).toBe('button');
    expect(ends[0]?.picture).toBeNull();
  });
});

it('looks at the place on the screen, for over a frame of another site x and y count from that frame', async () => {
  page.emit('before-mouse-event', { preventDefault: () => undefined }, { type: 'mouseMove', x: 30, y: 30, globalX: 230, globalY: 230 });
  await settled();
  expect(page.asked).toContain('dreyPointing.at(130, 180)');
});

describe('a form field in the picture', () => {
  it('is painted over, and nothing beside it', () => {
    const bitmap = Buffer.alloc(4 * 3 * 4);
    paintOver(bitmap, { x: 10, y: 10, width: 4, height: 3 }, [{ x: 11, y: 11, width: 2, height: 50 }, { x: 0, y: 0, width: 5, height: 5 }]);
    const painted = Array.from({ length: 12 }, (_, at) => bitmap[at * 4] !== 0 && bitmap[at * 4 + 3] === 255);
    expect(painted.map(Number).join('')).toBe('000001100110');
  });
});
