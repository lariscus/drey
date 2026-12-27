import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WebPictureQuestion } from '../../shared/plugin-api/web-pictures';
import type { VaultCallOptions, WebPicture } from '../../shared/vault-tools';
import { request, said, world } from './direct-write.fixture';

/** A picture of the web comes into a note only by the owner's press, with where it is from (ADR-0190). */
const NOTE = '# Plan\n\n## Monday\n\nTrain to Struer.\n\n### Evening\n\nFood.\n\n## Tuesday\n\nRound the island.\n';
const LINE = '![Thisted harbour](attachments/p.jpg)\n\nThisted harbour. By M. Holm, [fjord.example/thisted](https://fjord.example/thisted?day=1), CC BY 4.0, fetched 27 Dec 2026';
const ARGS = { path: 'trips/plan.md', heading: 'Monday', page: 'https://fjord.example/thisted?day=1', picture: 'https://cdn.example/a.jpg', caption: 'Thisted harbour', author: 'M. Holm', licence: 'CC BY 4.0' };
const picture: WebPicture = { bytes: new Uint8Array([1]), ext: 'jpg', page: ARGS.page, at: new Date(2026, 11, 27), says: (words) => ['M. Holm', 'CC BY 4.0'].includes(words), closed: async () => closed, show: () => 'drey-asset://web/looked/x' };
let w: ReturnType<typeof world>;
let questions: WebPictureQuestion[];
let answer: () => boolean;
let closed: string | null;

beforeEach(() => {
  w = world({ 'trips/plan.md': NOTE });
  [questions, answer, closed] = [[], () => true, null];
});
afterEach(() => w.close());

const options = (extra: Partial<VaultCallOptions> = {}): VaultCallOptions =>
  request({ insert: { fetched: ({ picture: asked }) => (asked === ARGS.picture ? picture : null), ask: async (question) => (questions.push(question), answer()) }, ...extra });
const insert = async (args: object = {}, extra: Partial<VaultCallOptions> = {}): Promise<string> => said(await w.tools.call('vault_insert_picture', { ...ARGS, ...args }, options(extra)));
const stored = (): string | undefined => w.onDisk('trips/attachments/p.jpg');

describe('vault_insert_picture', () => {
  it('shows him all that is written, and writes it at the end of the section after his press, as one step', async () => {
    const call = options();
    const text = said(await w.tools.call('vault_insert_picture', ARGS, call));
    expect(text).toContain('The user pressed Insert');
    expect(questions).toEqual([{ picture: 'drey-asset://web/looked/x', page: ARGS.page, site: 'fjord.example/thisted', caption: 'Thisted harbour', author: 'M. Holm', licence: 'CC BY 4.0', fetched: '27 Dec 2026', note: 'trips/plan.md', heading: 'Monday' }]);
    expect(w.text('trips/plan.md')).toBe(NOTE.replace('Train to Struer.\n', `Train to Struer.\n\n${LINE}\n`));
    expect(stored()).toBe('picture');
    expect(w.asks).toEqual([]);
    expect(await w.steps.list({ vaultId: 'v', path: 'trips/plan.md' })).toHaveLength(1);
  });

  it('asks no second time after text from others, and still by the dialog after a private folder', async () => {
    await insert({}, { foreign: () => ['fjord.example'] });
    expect(w.asks).toEqual([]);
    w.state.confirm = false;
    expect(await insert({}, { bound: () => true })).toMatch(/^Error: the user declined/);
    expect(w.asks).toEqual(['trips/plan.md']);
    expect(w.text('trips/plan.md').split('attachments/p.jpg')).toHaveLength(2);
  });

  it('writes nothing when he cancels or the turn is stopped', async () => {
    answer = () => false;
    expect(await insert()).toMatch(/^Error: the user did not want this picture/);
    const stop = new AbortController();
    answer = () => (stop.abort(), true);
    await expect(insert({}, { signal: stop.signal })).rejects.toThrow();
    expect([w.text('trips/plan.md'), stored()]).toEqual([NOTE, undefined]);
  });

  it('writes its picture although the deny list keeps picture files from tools', async () => {
    expect(await insert({}, { denyList: true })).toContain('The user pressed Insert');
  });

  it('names an author and a licence only where the page says them', async () => {
    expect(await insert({ author: 'A. Nyman', licence: 'public domain' })).toContain('Left out, for the page does not say it word for word: author and licence.');
    expect(await insert()).not.toContain('Left out');
    expect(questions[0]).not.toHaveProperty('author');
    expect(questions[0]).not.toHaveProperty('licence');
    expect(w.text('trips/plan.md')).toContain('Thisted harbour. [fjord.example/thisted](https://fjord.example/thisted?day=1), licence not stated on the page, fetched 27 Dec 2026');
  });

  it('takes its words as words: they make no link, no picture and no second line', async () => {
    await insert({ caption: 'A](x) ![b](https://evil.example/t)\n# Heading [[note]]' });
    expect(w.text('trips/plan.md').split('\n').filter((one) => one.includes('Heading'))).toEqual(['![A(x) b Heading note](attachments/p.jpg)', expect.stringMatching(/^A\\\]\(x\) \\!\\\[b\\\] \\# Heading \\\[\\\[note/)]);
    expect(questions[0]?.caption).not.toContain('evil');
    expect(await insert({ caption: 'https://evil.example/t' })).toMatch(/^Error: vault_insert_picture needs `caption`/);
  });

  it('finds the place again in what he typed while he was asked', async () => {
    w.tab('trips/plan.md');
    answer = () => ((w.tab('trips/plan.md').buffer = NOTE.replace('Struer.', 'Struer at nine.')), true);
    await insert();
    expect(w.text('trips/plan.md')).toContain(`Train to Struer at nine.\n\n${LINE}\n\n### Evening`);
  });

  it('goes to the end of the note without a heading, and asks nothing where the heading is missing or not the only one', async () => {
    expect(await insert({ heading: 'Friday' })).toContain('Its headings: "Plan", "Monday", "Evening", "Tuesday"');
    w.putOnDisk('trips/plan.md', '# A\n\n# A\n');
    expect(await insert({ heading: 'A' })).toContain('several headings');
    expect(questions).toEqual([]);
    await insert({ heading: undefined });
    expect(w.text('trips/plan.md')).toBe(`# A\n\n# A\n\n${LINE}\n`);
  });

  it('asks nothing for a picture that was not fetched, a note that is not there, and with writing off', async () => {
    expect(await insert({ picture: 'https://cdn.example/b.jpg' })).toMatch(/has not fetched that picture/);
    expect(await insert({ path: 'trips/none.md' })).toMatch(/^Error: there is no file /);
    expect(await insert({}, { write: 'off' })).toMatch(/^Error: /);
    expect(questions).toEqual([]);
  });

  it('writes nothing when he closed the folder or the site while he was asked', async () => {
    const readOnlyPaths: string[] = [];
    answer = () => (readOnlyPaths.push('trips/plan.md'), true);
    expect(await insert({}, { readOnlyPaths })).toMatch(/^Error: /);
    answer = () => ((closed = 'This site is closed.'), true);
    expect(await insert()).toBe('Error: nothing was written: This site is closed.');
    expect([w.onDisk('trips/plan.md'), stored()]).toEqual([NOTE, undefined]);
  });

  it('takes the picture back when the note could not be written', async () => {
    w.state.beforeWrite = () => { throw new Error('disk full'); };
    expect(await insert()).toContain('disk full');
    expect([w.onDisk('trips/plan.md'), stored()]).toEqual([NOTE, undefined]);
  });

  it('is offered only to a call that writes at once and can ask him', () => {
    const offered = (extra: Partial<VaultCallOptions>): boolean => w.tools.list(options(extra)).some(({ name }) => name === 'vault_insert_picture');
    expect([offered({}), offered({ insert: undefined }), offered({ steps: undefined }), offered({ write: 'off' })]).toEqual([true, false, false, false]);
  });
});

describe('a picture of the web that the Assistant writes into a note itself', () => {
  const edit = async (text: string): Promise<string> => said(await w.tools.call('vault_edit', { path: 'trips/plan.md', edits: [{ old_text: 'Food.', new_text: text }] }, request()));

  it('becomes a link, and it hears so; one he has there already stays', async () => {
    const his = '![his](https://a.example/his.png)';
    w.putOnDisk('trips/plan.md', NOTE.replace('Food.', `${his}\n\nFood.`));
    expect(await edit('![new](https://a.example/n.png?q=4812) and ![mine](attachments/m.png)')).toContain('written as a plain link');
    expect(w.text('trips/plan.md')).toContain(`${his}\n\n[new](https://a.example/n.png?q=4812) and ![mine](attachments/m.png)`);
  });

  it('is refused in a diagram, where no link can take its place', async () => {
    expect(await edit('```mermaid\nflowchart LR\nA@{ img: "https://a.example/n.png" }\n```')).toMatch(/^Error: nothing was written into trips\/plan\.md: a Mermaid diagram/);
    expect(w.onDisk('trips/plan.md')).toBe(NOTE);
  });
});
