import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PlaceRequest } from '../shared/messages';
import { Looks } from './looks';

/** Which page speaks of a component, and that only pages of the project are read. */

const HOME = 'docs/architecture';
const row = (name: string): string => `| \`${name}\` | something |`;
const table = (...names: string[]): string => ['| Component | Decides |', '|---|---|', ...names.map(row)].join('\n');
const CHANGE = (page: string, text: string): string =>
  ['# Waits', '', '### Architecture change', '', '- verdict: changes', '- why: Because.', '- asks: behaviour; missing: "Something is new about the parts here."', '- change: Saver: waits', '', `<!-- page: ${page} -->`, '', '````markdown', text, '````', '', '<!-- end of pages -->', ''].join('\n');

let folder = '';
let root = '';
const looks = new Looks({ code: () => Promise.resolve(null) });
const place = (request: Partial<PlaceRequest>) => looks.place({ root, names: [], about: [], change: CHANGE(`${HOME}/none.md`, '# None'), page: null, ...request });
const about = (name: string): Partial<PlaceRequest> => ({ names: [name], about: [name] });

beforeEach(async () => {
  folder = await mkdtemp(path.join(os.tmpdir(), 'drey-pages-'));
  root = path.join(folder, 'project');
  await mkdir(path.join(root, HOME, 'saving'), { recursive: true });
  await mkdir(path.join(folder, 'elsewhere'));
  await writeFile(path.join(root, HOME, 'README.md'), '# The whole\n\n`Saver` and `Reader` are parts of it.\n');
  await writeFile(path.join(root, HOME, 'saving', 'README.md'), `# Saving\n\n${table('Saver', 'Queue')}\n`);
  await writeFile(path.join(folder, 'elsewhere', 'secret.md'), '# Secret\n\n`Saver` is here too, and `Hidden`.\n');
  await symlink(path.join(folder, 'elsewhere'), path.join(root, HOME, 'out'), 'junction');
});
afterEach(() => rm(folder, { recursive: true, force: true }));

describe('the page of a component', () => {
  it('is the one that says most about it, and the others that name it can be chosen', async () => {
    const { pages, page } = await place(about('Saver'));
    expect(pages.map(({ title }) => title)).toEqual(['Saving', 'The whole']);
    expect(page?.path).toBe(`${HOME}/saving/README.md`);
    expect((await place({ ...about('Saver'), page: `${HOME}/README.md` })).page?.title).toBe('The whole');
  });

  it('is none where no page names it, and that is told from a project without pages', async () => {
    expect(await place(about('Save'))).toEqual({ hasPages: true, pages: [], page: null, notCompared: null });
    await rm(path.join(root, HOME), { recursive: true });
    expect(await place(about('Saver'))).toEqual({ hasPages: false, pages: [], page: null, notCompared: null });
  });

  it('comes from the change first, with its words', async () => {
    const change = CHANGE(`${HOME}/README.md`, '# The whole\n\n`Saver` waits, `Reader` does not.');
    const { pages, page } = await place({ ...about('Saver'), change });
    expect(pages.map(({ title }) => title)).toEqual(['The whole', 'Saving']);
    expect(JSON.stringify(page)).toContain('waits');
    expect((await place({ change })).page?.path).toBe(`${HOME}/README.md`);
  });

  it('is not shown with its text of today when the new text could not be put into it', async () => {
    const change = CHANGE(`${HOME}/README.md; was: ## Savers`, '## Savers\n\n`Saver` waits.');
    const { page, pages, notCompared } = await place({ ...about('Saver'), change });
    expect([page, notCompared?.path]).toEqual([null, `${HOME}/README.md`]);
    expect(notCompared?.why[0]).toContain('has no section "## Savers"');
    expect((await place({ change })).notCompared?.path).toBe(`${HOME}/README.md`);
    // Another page that names it can still be read.
    expect((await place({ ...about('Saver'), change, page: pages[1]!.path })).page?.title).toBe('Saving');
  });

  it('is looked through for the sentences a change says are missing', async () => {
    const asks = async (sentence: string): Promise<unknown> => {
      const text = CHANGE(`${HOME}/README.md`, '# The whole\n\n`Saver` waits.').replace('Something is new about the parts here.', sentence);
      return (await looks.look(root, { kind: 'change', text }))!.change!.checked.asks?.map(({ standing }) => standing);
    };
    expect(await asks('Saver and Reader are parts of it.')).toEqual(['contradicts']);
    expect(await asks('Saver and Reader wait for it.')).toEqual(['agrees']);
  });

  it('is never read through a link that leads out of the project', async () => {
    expect((await place(about('Hidden'))).pages).toEqual([]);
    const look = await looks.look(root, { kind: 'change', text: CHANGE(`${HOME}/out/secret.md`, '# Secret\n\n`Saver` is gone.') });
    expect(JSON.stringify(look!.change!.checked)).not.toContain('Hidden');
    expect(JSON.stringify(look!.change!.checked)).toContain('it does not lie in the project');
  });
});
