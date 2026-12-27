import { describe, expect, it } from 'vitest';
import { attachedPdfLine } from './attached';
import type { PdfReader } from './types';

const bytes = async (): Promise<Uint8Array> => new Uint8Array(2048);
const reader = (read: PdfReader['read']): PdfReader => ({ read });
/** Loads the file and then reads until it is ended. */
const slow = reader(async (source, _window, signal) => {
  const ended = new Promise<never>((_resolve, reject) => signal!.addEventListener('abort', () => reject(Object.assign(new Error('ended'), { name: 'AbortError' })), { once: true }));
  await (source as () => Promise<unknown>)();
  return ended;
});

describe('the line of an attached PDF', () => {
  it('says size, pages and title, and nothing of a size it does not know', async () => {
    const good = reader(async (source) => (await (source as () => Promise<unknown>)(), { kind: 'pages', count: 3, title: 'Tides', read: [{ page: 1, lines: ['x'] }] }));
    expect(await attachedPdfLine(good, bytes)).toBe('[named only: PDF, 2 KB, 3 pages, title "Tides"]');
    expect(await attachedPdfLine(reader(async () => ({ kind: 'unreadable', fault: 'too-large' })), bytes)).toBe('[named only: PDF. It is larger than 50 MB and is not opened]');
  });

  it('gives up on a file that takes long, and ends at once with Stop', async () => {
    expect(await attachedPdfLine(slow, bytes, undefined, 20)).toMatch(/^\[named only: PDF, 2 KB\. It took too much time or memory/);
    const stop = new AbortController();
    const asked = attachedPdfLine(slow, bytes, stop.signal);
    stop.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
  });
});
