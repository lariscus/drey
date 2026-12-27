/** Asks a page through Drey's reading script, in a world of its own that the page's scripts see nothing of. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { WebContents } from 'electron';

/** Any number but 0, the page's world, 999, Electron's own, and pointing's. */
const WORLD = 1177;
/** A page that does not answer in this time is stuck. */
const ANSWER_MS = 10_000;

let script: Promise<string> | null = null;
const readingScript = (): Promise<string> => (script ??= readFile(path.join(__dirname, '..', '..', 'page', 'reading.js'), 'utf8'));

export async function within<T>(work: Promise<T>, most: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('no-answer')), most);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

export async function askReading(contents: Pick<WebContents, 'executeJavaScriptInIsolatedWorld'>, code: string): Promise<unknown> {
  const reading = await readingScript();
  return within(contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `${reading}\n;${code}` }]), ANSWER_MS);
}
