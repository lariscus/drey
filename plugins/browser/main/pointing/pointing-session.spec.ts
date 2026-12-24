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
  fields: unknown = [];
  executeJavaScript = (): Promise<unknown> => Promise.resolve();
  executeJavaScriptInIsolatedWorld = (_world: number, [{ code }]: { code: string }[]): Promise<unknown> => {
    this.asked.push(code);
    return Promise.resolve(code.includes('.take') ? this.take : code.includes('.hints') ? this.hints : code.includes('.fields') ? this.fields : undefined);
  };
  capturePage = () =>
    Promise.resolve({
      isEmpty: () => false,
      getSize: () => ({ width: 100, height: 100 }),
      crop: ({ width, height }: { width: number; height: number }) => ({ toBitmap: () => Buffer.alloc(width * height * 4) }),
      toPNG: () => new Uint8Array([2]),
    });
  getURL = (): string => 'http://owner:secret@localhost:3000/shop';
  getTitle = (): string => 'Shop';
  getZoomFactor = (): number => 1;
  focus = (): void => undefined;
  isDestroyed = (): boolean => false;
}

let page: FakePage;
let ends: (PickedElement | null)[];
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  page = new FakePage();
  ends = [];
  new PointingSession(page as never, { scripts: () => Promise.resolve({ pointing: '', hints: '' }), ended: (picked) => ends.push(picked) }).start();
});

async function click(): Promise<boolean> {
  let kept = false;
  page.emit('before-mouse-event', { preventDefault: () => (kept = true) }, { type: 'mouseUp', button: 'left', x: 5, y: 5 });
  await settled();
  return kept;
}

describe('pointing at an element', () => {
  it('picks with a click the page never gets', async () => {
    expect(await click()).toBe(true);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.element).toMatchObject({ page: { address: 'http://localhost:3000/shop', title: 'Shop' }, tag: 'button', name: 'Buy' });
    expect(ends[0]?.picture).not.toBeNull();
  });

  it('ends when the page goes elsewhere, and takes nothing from the next one', async () => {
    page.emit('did-start-navigation', { isMainFrame: false });
    expect(ends).toEqual([]);
    page.emit('did-start-navigation', { isMainFrame: true });
    expect(ends).toEqual([null]);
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
    page.fields = 'none';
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

describe('a form field in the picture', () => {
  it('is painted over, and nothing beside it', () => {
    const bitmap = Buffer.alloc(4 * 3 * 4);
    paintOver(bitmap, { x: 10, y: 10, width: 4, height: 3 }, [{ x: 11, y: 11, width: 2, height: 50 }, { x: 0, y: 0, width: 5, height: 5 }]);
    const painted = Array.from({ length: 12 }, (_, at) => bitmap[at * 4] !== 0 && bitmap[at * 4 + 3] === 255);
    expect(painted.map(Number).join('')).toBe('000001100110');
  });
});
