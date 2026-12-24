import { TestBed } from '@angular/core/testing';
import { EditorService } from './editor.service';
import { PaneService } from '../panes';
import { PagerService } from '../panes';
import { DreyApi } from '../../../shared/ipc-api';

/** The document area's width for `columns` readable columns of 768 and their seams. */
const areaFor = (columns: number): number => columns * 769 - 1;

const DATE = '2026-12-12';
const EXTERNAL = 'C:\\temp\\outside.md';

/**
 * D-217 (the follow-up of D-216): a document opened again by any open path -- the Files panel, the quick switcher, a
 * link, a command -- that is in view on the band takes the caret, and nothing moves; one out of view is pulled to the
 * middle, as before.
 */
describe('Opening a document that is open already (D-217)', () => {
  let editor: EditorService;
  let panes: PaneService;
  let pager: PagerService;

  beforeEach(async () => {
    localStorage.clear();
    const fakeApi: Partial<DreyApi> = {
      readVaultFile: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
      readVaultFileIfPresent: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
      readExternalFile: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
    };
    window.dreyApi = fakeApi as DreyApi;
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    pager = TestBed.inject(PagerService);
    await editor.openDailyNote(DATE);
    for (const p of ['a.md', 'b.md', 'c.md']) {
      await editor.openFile(p, undefined, { keepFocused: true });
    }
    await editor.openExternalFile(EXTERNAL);
    editor.openHelpDoc('help/manual.md', 'Manual', '# Manual');
    editor.openScratch('scratch://notes', 'scratch');
    editor.addPluginDoc('browser', 'browser://1', 'Browser');
    for (const p of ['d.md', 'e.md']) {
      await editor.openFile(p, undefined, { keepFocused: true });
    }
    pager.setAreaWidth(areaFor(3));
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  /** The band's document keys, in order. */
  const keys = (): string[] => panes.band().map((id) => panes.pane(id)?.active ?? '');
  const keyOf = (fragment: string): string => keys().find((k) => k.includes(fragment))!;
  const paneOf = (fragment: string): string => panes.band()[keys().indexOf(keyOf(fragment))];

  /** Puts the band so the document stands in view beside the middle, not in it. */
  const besideTheMiddle = (fragment: string): void => {
    const at = keys().indexOf(keyOf(fragment));
    const middle = at > 0 && at < panes.band().length - 1 ? at + 1 : at === 0 ? 1 : at - 1;
    panes.setActive(panes.band()[middle]);
    expect(panes.inView(paneOf(fragment))).toBe(true);
    expect(panes.activeId()).not.toBe(paneOf(fragment));
  };

  /** Puts the band so the document is out of view. */
  const outOfView = (fragment: string): void => {
    const at = keys().indexOf(keyOf(fragment));
    const far = at < panes.band().length / 2 ? panes.band().length - 1 : 0;
    panes.setActive(panes.band()[far]);
    expect(panes.inView(paneOf(fragment))).toBe(false);
  };

  const paths: ReadonlyArray<readonly [string, string, () => Promise<void> | void]> = [
    ['the Files panel and the quick switcher (openFile)', 'b.md', () => editor.openFile('b.md')],
    ['a link to a line (openFileAt)', 'b.md', () => editor.openFileAt('b.md', 1)],
    ['a command naming an open document (activate)', 'b.md', () => editor.activate('b.md')],
    ['the daily note', DATE, () => editor.openDailyNote(DATE)],
    ['a file outside the vault', 'outside.md', () => editor.openExternalFile(EXTERNAL)],
    ['a manual page', 'help/manual.md', () => editor.openHelpDoc('help/manual.md', 'Manual', '# Manual')],
    ['a scratch document', 'scratch://notes', () => editor.openScratch('scratch://notes', 'scratch')],
    ['a plugin tab', 'browser://1', () => editor.addPluginDoc('browser', 'browser://1', 'Browser')],
  ];

  for (const [name, fragment, reopen] of paths) {
    it(`${name}: in view, it takes the caret and nothing moves`, async () => {
      besideTheMiddle(fragment);
      const band = [...panes.band()];
      const slots = [...pager.current().slots()];
      const active = panes.activeId();
      await reopen();
      expect(panes.band()).toEqual(band);
      expect(pager.current().slots()).toEqual(slots);
      expect(panes.activeId()).toBe(active);
      expect(panes.focusedId()).toBe(paneOf(fragment));
    });

    it(`${name}: out of view, it is pulled into view with the caret`, async () => {
      outOfView(fragment);
      const band = [...panes.band()];
      await reopen();
      expect(panes.band()).toEqual(band);
      expect(panes.activeId()).toBe(paneOf(fragment));
      expect(panes.inView(paneOf(fragment))).toBe(true);
      expect(panes.focusedId()).toBe(paneOf(fragment));
    });
  }
});
