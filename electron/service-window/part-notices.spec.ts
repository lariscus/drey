import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ServiceNotice, ServicePartView } from '../../shared/plugin-api/service-view';
import type { DreyLauncher } from './drey-launcher';
import { NoticeFile } from './notice-record';
import { PartNotices } from './part-notices';

const notice = (id: string, over: Partial<ServiceNotice> = {}): ServiceNotice => ({ id, tag: id, title: `About ${id}`, ...over });
const view = (...notices: readonly ServiceNotice[]): ServicePartView => ({ rows: {}, notices });

describe('PartNotices', () => {
  let home: string;
  let file: string;
  /** What the operating system shows, whichever run put it there. */
  let shown: { id: string; title: string; open: boolean }[];
  let drey: { open: Mock<DreyLauncher['open']> };
  /** The files of every run of a test: they write on after a look. */
  let stores: NoticeFile[];

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-notices-'));
    file = path.join(home, 'service-window', 'notices.json');
    shown = [];
    stores = [];
    drey = { open: vi.fn() };
  });
  afterEach(async () => {
    await Promise.all(stores.map((store) => store.idle()));
    fs.rmSync(home, { recursive: true, force: true });
  });

  /** A run of the process. */
  function run() {
    const store = new NoticeFile(file);
    stores.push(store);
    let click: (id: string | null) => void = () => undefined;
    const prepare = vi.fn((clicked: typeof click) => void (click = clicked));
    const notices = new PartNotices(
      {
        prepare,
        show: (id, { title }) => {
          const one = { id, title, open: true };
          shown.push(one);
          return { close: () => void (one.open = false) };
        },
      },
      drey,
      store,
    );
    return { look: (views: Readonly<Record<string, ServicePartView>>) => notices.look(views), click: (id: string | null) => click(id), prepare, ended: () => store.idle() };
  }
  const titles = (): string[] => shown.map(({ title }) => title);

  it('only remembers what a part lists at the very first look at it, also when the part comes later', () => {
    const { look } = run();
    look({ one: view(notice('a')) });
    look({ one: view(notice('a')), two: view(notice('old')) });
    expect(titles()).toEqual([]);
    look({ one: view(notice('b'), notice('a')), two: view(notice('new'), notice('old')) });
    expect(titles()).toEqual(['About b', 'About new']);
  });

  it('shows each id once: while it stands, when it was gone for a while, and in a later run', async () => {
    const first = run();
    const looks: Readonly<Record<string, ServicePartView>>[] = [{ one: view() }, { one: view(notice('a')) }, { one: view(notice('a')) }, { one: view() }, { one: view(notice('a')) }, {}, { one: view(notice('a')) }];
    looks.forEach((views) => first.look(views));
    await first.ended();
    run().look({ one: view(notice('a')) });
    expect(titles()).toEqual(['About a']);
  });

  it('shows in the next run what came between the two', async () => {
    const first = run();
    first.look({ one: view(notice('a')) });
    await first.ended();
    run().look({ one: view(notice('b'), notice('a')) });
    expect(titles()).toEqual(['About b']);
  });

  it('of many new ones the three newest come, the newest last, one of each tag; the others count as told', () => {
    const { look } = run();
    look({ one: view() });
    const many = view(notice('e', { tag: 't' }), notice('d', { tag: 't' }), notice('c'), notice('b'), notice('a'));
    look({ one: many });
    look({ one: many });
    expect(titles()).toEqual(['About b', 'About c', 'About e']);
  });

  it('keeps knowing what stands, however many came after it, and the file stays small', async () => {
    const first = run();
    first.look({ one: view(notice('stays')) });
    for (let at = 0; at < 1_000; at++) {
      first.look({ one: view(notice(`n${at}`), notice('stays')) });
    }
    await first.ended();
    expect(titles()).toHaveLength(1_000);
    expect(titles()).not.toContain('About stays');
    expect(shown.filter(({ open }) => open)).toHaveLength(50);
    expect(fs.statSync(file).size).toBeLessThan(10_000);
  });

  it('closes the one of the same tag first; the same tag of another part is another', () => {
    const { look } = run();
    look({ one: view(), two: view() });
    look({ one: view(notice('a', { tag: 't' })), two: view(notice('x', { tag: 't' })) });
    look({ one: view(notice('b', { tag: 't' }), notice('a', { tag: 't' })) });
    expect(shown.map(({ title, open }) => [title, open])).toEqual([['About a', false], ['About x', true], ['About b', true]]);
    expect(shown[2]!.id).toBe(shown[0]!.id);
    expect(shown[1]!.id).not.toBe(shown[0]!.id);
  });

  it('a click opens what the notice names, once, however often it is told; a new notice of the tag opens again', () => {
    const { look, click } = run();
    look({ one: view() });
    look({ one: view(notice('a', { tag: 't', open: 'T-1' })) });
    click(shown[0]!.id);
    click(shown[0]!.id);
    expect(drey.open.mock.calls).toEqual([[{ part: 'one', open: 'T-1' }]]);
    look({ one: view(notice('b', { tag: 't', open: 'T-2' })) });
    click(shown[1]!.id);
    expect(drey.open.mock.calls[1]).toEqual([{ part: 'one', open: 'T-2' }]);
  });

  it('a click on one of an earlier run opens the same; one that nobody knows opens Drey as it is', async () => {
    const first = run();
    first.look({ one: view() });
    first.look({ one: view(notice('a', { open: 'T-1' })) });
    await first.ended();
    const second = run();
    second.look({ one: view(notice('a', { open: 'T-1' })) });
    second.click(shown[0]!.id);
    second.click('0123456789abcdef');
    second.click(null);
    expect(drey.open.mock.calls).toEqual([[{ part: 'one', open: 'T-1' }], [undefined], [undefined]]);
  });

  it('writes no word of a notice into the file but the one that says what to open', async () => {
    const first = run();
    first.look({ one: view() });
    first.look({ one: view(notice('secret-id', { tag: 'secret-tag', title: 'secret title', body: 'secret body', open: 'T-1' })) });
    await first.ended();
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('T-1');
    expect(text).not.toContain('secret');
  });

  it.each(['', '{ "told": {', 'null', '[1]', '{"told":{"one":"x","../two":[]},"standing":{"zz":{"part":"one"},"0123456789abcdef":{"part":5}}}'])('a broken file (%s) counts as none: silent at first, then as ever', async (text) => {
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, text);
    const { look, ended } = run();
    look({ one: view(notice('a')) });
    look({ one: view(notice('b'), notice('a')) });
    await ended();
    expect(titles()).toEqual(['About b']);
    expect(Object.keys((JSON.parse(fs.readFileSync(file, 'utf8')) as { told: object }).told)).toEqual(['one']);
  });

  it('prepares and writes nothing while no part has news to report', async () => {
    const { look, prepare, ended } = run();
    look({ one: { rows: {} } });
    await ended();
    expect(prepare).not.toHaveBeenCalled();
    expect(fs.existsSync(file)).toBe(false);
    look({ one: view() });
    look({ one: view(notice('a')) });
    await ended();
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});
