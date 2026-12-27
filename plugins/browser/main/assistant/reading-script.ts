/** Asks a page through Drey's scripts, in a world of its own that the page's scripts see nothing of. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { WebContents } from 'electron';

/** Any number but 0, the page's world, 999, Electron's own, and pointing's. */
const WORLD = 1177;
/** A page that does not answer in this time is stuck. */
const ANSWER_MS = 10_000;

const scripts = new Map<string, Promise<string>>();
function scriptOf(name: 'reading' | 'using'): Promise<string> {
  const script = scripts.get(name) ?? readFile(path.join(__dirname, '..', '..', 'page', `${name}.js`), 'utf8');
  scripts.set(name, script);
  return script;
}

export async function within<T>(work: Promise<T>, most: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('no-answer')), most);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

type PageOf = Pick<WebContents, 'executeJavaScriptInIsolatedWorld'>;

async function run(contents: PageOf, name: 'reading' | 'using', code: string): Promise<unknown> {
  return contents.executeJavaScriptInIsolatedWorld(WORLD, [{ code: `${await scriptOf(name)}\n;${code}` }]);
}
const ask = (contents: PageOf, name: 'reading' | 'using', code: string): Promise<unknown> => within(run(contents, name, code), ANSWER_MS);

export const askReading = (contents: PageOf, code: string): Promise<unknown> => ask(contents, 'reading', code);

/** The half that types and presses (`page/using.ts`), in the same world. */
export const askUsing = (contents: PageOf, code: string): Promise<unknown> => ask(contents, 'using', code);

/** Something that happens in the page some time, or never. */
export const hearUsing = (contents: PageOf, code: string): Promise<unknown> => run(contents, 'using', code);
