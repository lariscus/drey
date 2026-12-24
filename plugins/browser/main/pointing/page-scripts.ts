/** The two scripts of `page/`, as the build left them beside this plugin's main side. Read at the first use. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface PageScripts {
  /** Runs in the isolated world. */
  readonly pointing: string;
  /** Runs in the page's own world. */
  readonly hints: string;
}

const PAGE = path.join(__dirname, '..', '..', 'page');
const read = (name: string): Promise<string> => readFile(path.join(PAGE, name), 'utf8');

export async function pageScripts(): Promise<PageScripts> {
  const [pointing, hints] = await Promise.all([read('pointing.js'), read('hints.js')]);
  return { pointing, hints };
}
