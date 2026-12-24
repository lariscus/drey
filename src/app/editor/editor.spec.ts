import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { undo } from '@codemirror/commands';
import type { EditorView } from '@codemirror/view';
import { vi } from 'vitest';
import { Editor } from './editor';
import { EditorPrefsService } from './editor-prefs.service';
import { EditorService } from '../services/editor.service';
import { MenuContributionsService, MetaBarItemsService } from '../plugin-host';
import { SettingsService } from '../services/settings.service';
import { KeybindingService } from '../keybindings';
import { WikilinkService } from './wikilinks';
import { MarkdownSurface } from './markdown-surface/markdown-surface';
import { DreyApi, NoteSaveRequest } from '../../../shared/ipc-api';
import { normalizeAppConfig } from '../../../shared/app-config';
import { i18n } from '../../../shared/i18n';
import { PaneService } from '../panes';
import { PdfPageRequests } from '../pdf-viewer';

/**
 * req-763: a document opened enters the band as a pane of its own, so the fixture's editor follows the
 * caret's pane after every open -- as the column the document lands in would show it.
 */
function followCaret(editor: EditorService, fixture: () => ComponentFixture<Editor>): void {
  const panes = TestBed.inject(PaneService);
  const openFile = editor.openFile.bind(editor);
  const openFileAt = editor.openFileAt.bind(editor);
  const follow = (): void => fixture().componentRef.setInput('paneId', panes.focusedId());
  Object.assign(editor, {
    openFile: async (...args: Parameters<EditorService['openFile']>) => {
      await openFile(...args);
      follow();
    },
    openFileAt: async (...args: Parameters<EditorService['openFileAt']>) => {
      await openFileAt(...args);
      follow();
    },
  });
}

const RICH = [
  '# Doc',
  '',
  '| a | b |',
  '| - | - |',
  '| 1 | 2 |',
  '',
  '- [ ] todo',
  '- [x] done',
  '',
  'Body with **bold** text.',
  '',
  '```ts',
  'const answer: number = 42;',
  '```',
  '',
].join('\n');

const LEADING = '| a | b |\n| - | - |\n| 1 | 2 |';
const LINKS = '# Links\n\n[page](paper.pdf#page=3) [there](fm.md#real-heading) [here](#Last%20one)\n\n## Last one\n';
const WIKI = 'See [[Plan]] and [[daily/todo|the list]] now.\n';

describe('Editor', () => {
  let fixture: ComponentFixture<Editor>;
  let editor: EditorService;

  beforeAll(() => {
    // The caret memory (milestone 50) measures caret positions on leave,
    // and the scroll restore awaits real animation frames -- both make
    // CodeMirror measure / ask for Range layout APIs, which jsdom lacks.
    // Hand them one plausible 10x16 rect so measurements stay sane.
    const rect = {
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 10,
      bottom: 16,
      width: 10,
      height: 16,
      toJSON: () => ({}),
    } as DOMRect;
    Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  });

  beforeEach(async () => {
    const fakeApi: Partial<DreyApi> = {
      readVaultFile: (relativePath: string) => {
        const content =
          relativePath === 'fm.md'
            ? '---\ntype: notiz\n---\n\n# Real heading\n'
            : relativePath === 'rich.md'
              ? RICH
              : relativePath === 'wiki.md'
                ? WIKI
                : relativePath === 'links.md'
                  ? LINKS
                : relativePath === 'table.md'
                  ? `${LEADING}\n\nAfter.\n`
                  : relativePath === 'tags.md'
                  ? '# Head\n\ntagged body #sailing\n'
                  : '# Title\n\nsome **bold** text';
        return Promise.resolve({ content, modifiedMs: 1 });
      },
      writeVaultFile: () => Promise.resolve(2),
      saveNote: (request) =>
        Promise.resolve({
          path: request.path,
          content: request.body,
          modifiedMs: 2,
        }),
    };
    window.dreyApi = fakeApi as DreyApi;

    await TestBed.configureTestingModule({ imports: [Editor] }).compileComponents();

    editor = TestBed.inject(EditorService);
    await editor.openFile('note.md');

    fixture = TestBed.createComponent(Editor);
    // The single pane `PaneService` starts with -- `EditorService.openFile`
    // above already put `note.md` there (whichever pane is focused).
    fixture.componentRef.setInput('paneId', 'p1');
    followCaret(editor, () => fixture);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  const compiled = () => fixture.nativeElement as HTMLElement;
  const cm = () => compiled().querySelector('.cm-content') as HTMLElement;
  const cmText = () => cm()?.textContent ?? '';

  async function openRich(): Promise<void> {
    await editor.openFile('rich.md');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('says why a file that is not UTF-8 takes no typing, and says nothing for other files', async () => {
    const sentence = (): string | undefined => compiled().querySelector('.encoding-note')?.textContent ?? undefined;
    expect(sentence()).toBeUndefined();
    window.dreyApi.readVaultFile = () => Promise.resolve({ content: 'Gr\ufffd\ufffde', modifiedMs: 1, otherEncoding: true });
    await editor.openFile('old.md');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(sentence()).toBe('Read only: this file is not UTF-8 text, and saving it would lose letters.');
    expect(cm().getAttribute('contenteditable')).toBe('false');
  });

  it('mounts one CodeMirror instance for the open file', () => {
    expect(compiled().querySelector('.cm-editor')).toBeTruthy();
    expect(cmText()).toContain('some');
  });

  it('has no zoom of its own: no --drey-editor-scale on the host (req-475)', () => {
    expect(compiled().style.getPropertyValue('--drey-editor-scale')).toBe('');
  });

  it('lands in live preview: text is rendered, syntax markers are concealed', () => {
    // The cursor sits at 0 (on the heading line), so `# ` stays revealed --
    // but the `**` around bold further down must be concealed.
    expect(editor.viewMode()).toBe('live');
    expect(cmText()).toContain('bold');
    expect(cmText()).not.toContain('**');
  });

  it('renders tables as widgets and task markers as drawn checkboxes', async () => {
    await openRich();

    expect(cm().querySelector('.lp-table table')).toBeTruthy();
    expect(cm().querySelector('.lp-table td')?.textContent).toBe('1');
    expect(cm().querySelector('.lp-table .lp-edit')).toBeTruthy();
    expect(cm().querySelectorAll('.lp-task .check-box')).toHaveLength(2);
    expect(cmText()).not.toContain('| a |');
  });

  it('styles fenced code as a block and conceals the fences', async () => {
    await openRich();

    expect(cm().querySelector('.lp-code')).toBeTruthy();
    expect(cmText()).toContain('const answer: number = 42;');
    expect(cmText()).not.toContain('```');
  });

  it('clicking a checkbox toggles the marker AND saves the note', async () => {
    const saves: string[] = [];
    window.dreyApi = {
      ...window.dreyApi,
      saveNote: (request: NoteSaveRequest) => {
        saves.push(request.body);
        return Promise.resolve({ path: request.path, content: request.body, modifiedMs: 2 });
      },
    } as DreyApi;
    await openRich();

    const box = cm().querySelector('.lp-task .check-box') as HTMLElement;
    expect(box).toBeTruthy();
    box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();

    expect(editor.bufferContent()).toContain('- [x] todo');
    // The click is the same explicit done-gesture as the Tasks panel's row
    // toggle: the surface saves it (deferred out of the CM update stack),
    // so the vault-scope consumers see it.
    await vi.waitFor(() => expect(saves.some((body) => body.includes('- [x] todo'))).toBe(true));
  });

  it('folds frontmatter behind a pill, expandable on click', async () => {
    await editor.openFile('fm.md');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const pill = cm().querySelector('.cm-fm-pill') as HTMLButtonElement;
    expect(pill).toBeTruthy();
    expect(pill.textContent).toContain('Frontmatter');
    expect(pill.textContent).not.toContain('field');
    expect(cmText()).not.toContain('type: notiz');
    expect(cmText()).toContain('Real heading');

    pill.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(cm().querySelector('.cm-fm-pill')).toBeNull();
    expect(cm().querySelector('.cm-fm-line')).toBeTruthy();
    expect(cmText()).toContain('type: notiz');
  });

  describe('the meta bar (board 9a)', () => {
    it('shows the Save disk only while the buffer differs from disk (req-373)', () => {
      expect(compiled().querySelector('.save')).toBeNull();

      editor.updateBuffer('note.md', '# Title\n\nedited');
      fixture.detectChanges();
      const save = compiled().querySelector('.save') as HTMLButtonElement;
      expect(save.classList).toContain('icon-btn');
      expect(save.getAttribute('aria-label')).toBe('Save');
      expect(save.textContent?.trim()).toBe('');
      expect(save.querySelector('app-icon')).toBeTruthy();
    });

    it('the mode button names the current mode; the ⋯ menu holds no modes (req-373)', () => {
      const button = compiled().querySelector('.mode-switch') as HTMLButtonElement;
      expect(button.getAttribute('aria-label')).toBe('Editor mode: Live Preview');
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(compiled().querySelectorAll('.more-menu [role="menuitemradio"]')).toHaveLength(0);
    });

    it('line numbers live in … → Document (req-468)', () => {
      expect(compiled().querySelector('.lines')).toBeNull();
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const row = [...compiled().querySelectorAll<HTMLButtonElement>('.more-menu [role="menuitemcheckbox"]')].find(
        (b) => b.querySelector('.lbl')?.textContent?.trim() === 'Line numbers',
      )!;
      expect(row).toBeTruthy();

      const before = editor.lineNumbers();
      row.click();
      fixture.detectChanges();
      expect(editor.lineNumbers()).toBe(!before);
      expect(compiled().querySelector('.more-menu')).toBeNull();
    });

    it('Line numbers in … follows the shown file: on and checked in a source file, off in a note, switched apart (req-1003)', async () => {
      const rowState = (): boolean | null => {
        (compiled().querySelector('.more') as HTMLButtonElement).click();
        fixture.detectChanges();
        const row = [...compiled().querySelectorAll<HTMLButtonElement>('.more-menu [role="menuitemcheckbox"]')].find(
          (b) => b.querySelector('.lbl')?.textContent?.trim() === 'Line numbers',
        );
        const state = row ? row.getAttribute('aria-checked') === 'true' : null;
        row?.click();
        fixture.detectChanges();
        return state;
      };
      expect(rowState()).toBe(false); // a note: off, and the click switched it on
      await editor.openFile('config.yaml');
      await fixture.whenStable();
      fixture.detectChanges();
      expect(compiled().querySelector('app-markdown-surface')).toBeTruthy();
      expect(editor.lineNumbersFor('config.yaml')).toBe(true);
      expect(rowState()).toBe(true);
      expect(editor.lineNumbersFor('config.yaml')).toBe(false);
      expect(editor.lineNumbersFor('note.md')).toBe(true);
    });

    it('… is the one menu of the bar: Formatting above Document, after Save and the mode button (req-468)', () => {
      const chrome = compiled().querySelector('.chrome') as HTMLElement;
      expect(chrome.querySelectorAll('.more')).toHaveLength(1);
      const toolbar = chrome.querySelector('app-markdown-toolbar') as HTMLElement;
      const children = [...toolbar.children];
      const actions = children.findIndex((el) => el.classList.contains('actions'));
      const more = children.findIndex((el) => el.classList.contains('more'));
      expect(actions).toBeGreaterThan(0);
      expect(more).toBeGreaterThan(actions);
      (chrome.querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const heads = [...compiled().querySelectorAll('.more-menu .menu-label')].map((el) => el.textContent?.trim());
      expect(heads).toEqual(['Formatting', 'Document']);
      const rows = [...compiled().querySelectorAll('.more-menu .lbl')].map((el) => el.textContent?.trim());
      expect(rows).toEqual(expect.arrayContaining(['Export as PDF…', 'Save as…', 'Line numbers']));
    });

    it("a plugin's editor-more row sits after Line numbers and runs on click (req-629)", () => {
      const run = vi.fn();
      TestBed.inject(MenuContributionsService).register([{ menu: 'editor-more', label: 'Template…', run }]);
      fixture.detectChanges();
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const rows = [...compiled().querySelectorAll<HTMLButtonElement>('.more-menu button')].filter((b) => b.querySelector('.lbl'));
      const labels = rows.map((b) => b.querySelector('.lbl')?.textContent?.trim());
      expect(labels.indexOf('Template…')).toBe(labels.indexOf('Line numbers') + 1);
      rows[labels.indexOf('Template…')]!.click();
      expect(run).toHaveBeenCalledTimes(1);
    });
  });

  describe('the meta bar follows the text column (req-728)', () => {
    const rect = (left: number, width: number): DOMRect =>
      ({ x: left, y: 0, left, top: 0, right: left + width, bottom: 0, width, height: 0, toJSON: () => ({}) }) as DOMRect;
    const host = (): HTMLElement => compiled() as HTMLElement;
    const bar = (): HTMLElement => compiled().querySelector('.chrome:not(.chrome-lines)') as HTMLElement;
    const inset = (): string => host().style.getPropertyValue('--path-inset');

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("writes the column's left edge inside the bar, with the column's own padding, to the host as --path-inset", () => {
      // jsdom lays nothing out: hand the boxes a 1015 px pane and the 784 px column, centred after an 18 px fold gutter.
      vi.spyOn(bar(), 'getBoundingClientRect').mockReturnValue(rect(345, 1015));
      const content = vi.spyOn(cm(), 'getBoundingClientRect').mockReturnValue(rect(345 + 18 + 115.5, 784));
      vi.spyOn(window, 'getComputedStyle').mockReturnValue({ paddingLeft: '32px' } as CSSStyleDeclaration);

      fixture.componentInstance.syncPathInset();
      expect(inset()).toBe('165.5px');

      // Line numbers on: the 64 px number column narrows the room, and the column moves 23 px to the right with the path.
      content.mockReturnValue(rect(345 + 18 + 64 + 74.5, 784));
      fixture.componentInstance.syncPathInset();
      expect(inset()).toBe('188.5px');
    });

    it("keeps the bar's own margin without a reading: no column laid out, or an edge nearer than the margin", () => {
      vi.spyOn(bar(), 'getBoundingClientRect').mockReturnValue(rect(345, 1015));
      const content = vi.spyOn(cm(), 'getBoundingClientRect').mockReturnValue(rect(0, 0));
      const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ paddingLeft: '32px' } as CSSStyleDeclaration);

      // A PlantUML diagram in the column's place: the surface is not laid out.
      fixture.componentInstance.syncPathInset();
      expect(inset()).toBe('16px');

      // A column flush with the pane's edge (no padding, no gutter): the path keeps the bar's 16 px.
      style.mockReturnValue({ paddingLeft: '0px' } as CSSStyleDeclaration);
      content.mockReturnValue(rect(345 + 2, 600));
      fixture.componentInstance.syncPathInset();
      expect(inset()).toBe('16px');
    });

    it('watches the line-number column too, so the Lines toggle moves the path (D-326)', async () => {
      const observed: string[] = [];
      class SpyObserver {
        observe(target: Element): void {
          observed.push([...target.classList].join('.'));
        }
        disconnect(): void {}
        unobserve(): void {}
      }
      vi.stubGlobal('ResizeObserver', SpyObserver);
      try {
        const second = TestBed.createComponent(Editor);
        second.componentRef.setInput('paneId', 'p1');
        await second.whenStable();
        second.detectChanges();
        await second.whenStable();
        expect(observed.some((c) => c.includes('cm-lineNumbers'))).toBe(true);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('is read again in the next frame after another document loads into the view', async () => {
      const read = vi.spyOn(fixture.componentInstance, 'syncPathInset');
      await editor.openFile('wiki.md');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(read).toHaveBeenCalled();
    });
  });

  describe("the slash menu's door to the strip (req-728)", () => {
    const surface = (): MarkdownSurface => fixture.debugElement.query(By.directive(MarkdownSurface)).componentInstance as MarkdownSurface;

    it("the pane editor hands it in: the catalog's label and detail lines, the preference's state and switch", () => {
      const door = surface().formattingToolbar();
      const prefs = TestBed.inject(EditorPrefsService);
      expect(door?.label).toBe('Formatting toolbar');
      expect(door?.pinDetail).toBe('Pin the formatting toolbar');
      expect(door?.unpinDetail).toBe('Unpin the formatting toolbar');
      expect(door?.pinned()).toBe(false);

      door?.toggle();
      expect(prefs.toolbar()).toBe(true);
      expect(door?.pinned()).toBe(true);
      fixture.detectChanges();
      expect(compiled().querySelector('.chrome .strip [data-item="bold"]')).toBeTruthy();
    });
  });

  describe('wikilinks (req-20)', () => {
    async function openWiki(): Promise<void> {
      await editor.openFile('wiki.md');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it('renders [[links]] as marked spans carrying target and alias', async () => {
      await openWiki();

      const links = [...cm().querySelectorAll('.cm-wikilink')];
      expect(links).toHaveLength(2);
      expect(links[0].getAttribute('data-wikilink')).toBe('Plan');
      expect(links[1].getAttribute('data-wikilink')).toBe('daily/todo');
      expect(links[1].getAttribute('data-alias')).toBe('the list');
    });

    it('Ctrl+click activates the wikilink through the service', async () => {
      await openWiki();
      const wiki = TestBed.inject(WikilinkService);
      const spy = vi.spyOn(wiki, 'open');

      const el = cm().querySelector('.cm-wikilink') as HTMLElement;
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
      fixture.detectChanges();

      expect(spy).toHaveBeenCalledWith('Plan', null, null, 'wiki.md');
    });

    it('a plain click does not activate', async () => {
      await openWiki();
      const wiki = TestBed.inject(WikilinkService);
      const spy = vi.spyOn(wiki, 'open');

      const el = cm().querySelector('.cm-wikilink') as HTMLElement;
      el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      fixture.detectChanges();

      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('Markdown links into a file', () => {
    async function follow(words: string): Promise<void> {
      await editor.openFile('links.md');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      const link = [...cm().querySelectorAll('.cm-lp-link')].find((el) => el.textContent === words) as HTMLElement;
      const opened = vi.spyOn(TestBed.inject(WikilinkService), 'openMarkdownLink');
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, ctrlKey: true }));
      await opened.mock.results[0]?.value;
    }

    it('open a PDF at the page they name', async () => {
      await follow('page');
      expect(editor.activePath()).toBe('paper.pdf');
      expect(TestBed.inject(PdfPageRequests).of('paper.pdf')?.page).toBe(3);
    });

    it('open a note at the heading they name', async () => {
      await follow('there');
      expect(editor.revealRequest()).toMatchObject({ key: 'fm.md', line: 5 });
    });

    it('go to a heading of the note they stand in', async () => {
      await follow('here');
      expect(editor.revealRequest()).toMatchObject({ key: 'links.md', line: 5 });
    });
  });

  describe('the mode menu (req-373)', () => {
    function openMenu(): HTMLElement {
      (compiled().querySelector('.mode-switch') as HTMLButtonElement).click();
      fixture.detectChanges();
      return compiled().querySelector('.mode-menu') as HTMLElement;
    }

    it('switches to source mode, showing the raw markdown', async () => {
      const menu = openMenu();
      const sourceItem = [...menu.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'Source',
      ) as HTMLButtonElement;
      sourceItem.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(editor.viewMode()).toBe('source');
      expect(cmText()).toContain('**bold**');
    });

    it('switches to view mode: read-only and never revealing raw markdown', async () => {
      await openRich();
      const menu = openMenu();
      const viewItem = [...menu.querySelectorAll('button')].find(
        (b) => b.textContent?.trim() === 'View',
      ) as HTMLButtonElement;
      viewItem.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(editor.viewMode()).toBe('view');
      // The caret sits at the top of the document, yet the heading marks
      // stay concealed (the view mode ignores the selection).
      expect(cmText()).toContain('Doc');
      expect(cmText()).not.toContain('# Doc');
      // Read-only: no editable surface for the user.
      expect(cm().getAttribute('contenteditable')).toBe('false');
    });

    it('marks the active mode with a check', () => {
      const menu = openMenu();
      const checked = menu.querySelector('button[aria-checked="true"]') as HTMLElement;
      expect(checked.textContent?.trim()).toBe('Live Preview');
      expect(checked.querySelector('app-icon')).toBeTruthy();
    });

    it('closes after a choice', () => {
      const menu = openMenu();
      (menu.querySelector('button') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(compiled().querySelector('.mode-menu')).toBeNull();
    });

    it('the formatting strip is not in the bar by default: the bar holds the path and the actions, and every button is in … (req-728)', () => {
      // Off unless pinned -- a machine that never moved the switch has no stored choice.
      expect(JSON.parse(localStorage.getItem('drey.editor') ?? '{}')).toEqual({});
      const bar = compiled().querySelector('.chrome app-markdown-toolbar') as HTMLElement;
      expect(bar).toBeTruthy();
      expect(compiled().querySelectorAll('.chrome .strip > *')).toHaveLength(0);
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const rows = [...compiled().querySelectorAll('.more-menu .lbl')].map((el) => el.textContent?.trim());
      expect(rows.slice(0, 3)).toEqual(['Bold', 'Italic', 'Strikethrough']);
      expect(rows.slice(0, 13)).toEqual([
        'Bold', 'Italic', 'Strikethrough', 'Text color', 'Inline code',
        'Paragraph style', 'Bullet list', 'Numbered list', 'Blockquote',
        'Link', 'Table', 'Clear formatting', 'Code block',
      ]);
    });

    it('pinned, the formatting strip sits in the meta bar and edits the document (req-468)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(true);
      fixture.detectChanges();
      const bar = compiled().querySelector('.chrome app-markdown-toolbar') as HTMLElement;
      expect(bar.querySelector('button[aria-label="Bold"]')).toBeTruthy();

      // Bold with the caret at 0 drops an empty marker pair.
      (bar.querySelector('button[aria-label="Bold"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(cmText()).toContain('****');

      // Blockquote is a button of the paragraph group (req-468) and prefixes the caret's line.
      (bar.querySelector('button[aria-label="Blockquote"]') as HTMLButtonElement).click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(cmText()).toContain('> ');
    });

    it('Formatting toolbar in … pins the bar and persists that; released, its buttons are in … again (req-468, req-728)', async () => {
      expect(compiled().querySelectorAll('.chrome .strip > button')).toHaveLength(0);
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const toggle = compiled().querySelector('.more-menu .toolbar-toggle') as HTMLButtonElement;
      expect(toggle.getAttribute('aria-checked')).toBe('false');

      toggle.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(compiled().querySelector('.chrome .strip [data-item="bold"]')).toBeTruthy();
      expect(JSON.parse(localStorage.getItem('drey.editor')!).toolbar).toBe(true);
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      // Pinned, … holds what left the bar (here nothing) and then the rare commands.
      const rows = [...compiled().querySelectorAll('.more-menu .lbl')].map((el) => el.textContent?.trim());
      expect(rows.slice(0, 2)).toEqual(['Clear formatting', 'Code block']);
      expect((compiled().querySelector('.more-menu .toolbar-toggle') as HTMLButtonElement).getAttribute('aria-checked')).toBe('true');
      (compiled().querySelector('.more-menu .toolbar-toggle') as HTMLButtonElement).click();
      fixture.detectChanges();
      expect(compiled().querySelectorAll('.chrome .strip > button')).toHaveLength(0);
      expect(JSON.parse(localStorage.getItem('drey.editor')!).toolbar).toBe(false);

      // The keyboard command and the palette go through the same pref.
      TestBed.inject(EditorPrefsService).toggleToolbar();
      fixture.detectChanges();
      expect(JSON.parse(localStorage.getItem('drey.editor')!).toolbar).toBe(true);
    });

    it('the … row and the toolbar carry the chord of the keyboard command (req-728)', () => {
      TestBed.inject(KeybindingService).register({ id: 'editor.toggleFormattingToolbar', label: 'Show or hide formatting toolbar', keybinding: 'Mod+F1', run: () => undefined });
      fixture.detectChanges();
      (compiled().querySelector('.more') as HTMLButtonElement).click();
      fixture.detectChanges();
      const toggle = compiled().querySelector('.more-menu .toolbar-toggle') as HTMLButtonElement;
      expect(toggle.querySelector('.key')?.textContent).toBe('Ctrl F1');
    });

    it('the ⋯ menu no longer carries a toolbar row', () => {
      const menu = openMenu();
      const labels = [...menu.querySelectorAll('button')].map((b) => b.textContent?.trim());
      expect(labels).not.toContain('Formatting toolbar');
    });

    it('renders the strip from a stored pinned choice at startup, and none without one (req-728)', async () => {
      // A stored choice is kept: the real app persists the pref and reopens notes as vault docKeys
      // (`v1::daily/x.md`) after a restart -- the pinned strip must survive both.
      for (const stored of [true, false, undefined]) {
        TestBed.resetTestingModule();
        localStorage.setItem('drey.editor', JSON.stringify(stored === undefined ? {} : { toolbar: stored }));
        await TestBed.configureTestingModule({ imports: [Editor] }).compileComponents();
        const freshEditor = TestBed.inject(EditorService);
        await freshEditor.openFile('daily/plan.md', 'v1');
        const fresh = TestBed.createComponent(Editor);
        fresh.componentRef.setInput('paneId', 'p1');
        await fresh.whenStable();
        fresh.detectChanges();
        const bold = fresh.nativeElement.querySelector('.chrome .strip [data-item="bold"]');
        expect(bold !== null, `stored ${String(stored)}`).toBe(stored === true);
      }
    });
  });

  describe('a note that starts with a table (D-331)', () => {
    const view = (): EditorView =>
      (fixture.debugElement.query(By.directive(MarkdownSurface)).componentInstance as MarkdownSurface).view!;
    const open = async (opening: Promise<void>): Promise<void> => {
      await opening;
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };

    it('opens with the caret behind it: rendered, at the top, unchanged, nothing to undo', async () => {
      await open(editor.openFile('table.md'));

      expect(view().state.selection.main.head).toBe(LEADING.length + 1);
      expect(view().scrollDOM.scrollTop).toBe(0);
      view().focus(); // the focused editor is the one that reveals the block under the caret
      view().dispatch({});
      expect(cm().querySelector('.lp-table table')).toBeTruthy();
      expect(cmText()).not.toContain('| a |');
      expect(view().state.doc.toString()).toBe(`${LEADING}\n\nAfter.\n`);
      expect(editor.docFor('table.md')!.bufferContent).toBe(editor.docFor('table.md')!.savedContent);
      expect(undo(view())).toBe(false);
    });

    it('a remembered caret wins', async () => {
      await open(editor.openFile('table.md'));
      view().dispatch({ selection: { anchor: 2 } });
      editor.updateBuffer('table.md', view().state.doc.toString() + 'x'); // dirty: the next open opens alongside
      await open(editor.openFile('rich.md'));
      await open(editor.openFile('table.md'));

      expect(view().state.selection.main.head).toBe(2);
    });

    it('a capture on the fresh load keeps its own scroll: the load\'s viewport guard is off', async () => {
      await open(editor.openFile('table.md'));
      editor.requestNewDailyEntry('captured');
      fixture.detectChanges();
      view().scrollDOM.scrollTop = 300;
      for (let frame = 0; frame < 3; frame++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }

      expect(view().scrollDOM.scrollTop).toBe(300);
    });

    it('a second open note with the very same text gets its own caret and undo history', async () => {
      await open(editor.openFile('table.md'));
      view().dispatch({ changes: { from: view().state.doc.length, insert: 'x' } });
      editor.updateBuffer('table.md', view().state.doc.toString());
      await open(editor.openFile('rich.md'));
      editor.updateBuffer('rich.md', editor.docFor('table.md')!.bufferContent);
      await open(editor.openFile('table.md'));
      view().dispatch({ changes: { from: view().state.doc.length, insert: 'y' } });
      editor.updateBuffer('table.md', view().state.doc.toString());
      editor.updateBuffer('rich.md', view().state.doc.toString());
      await open(editor.openFile('rich.md'));

      expect(undo(view())).toBe(false);
    });

    it('closing a note leaves its undo history behind when the next one has the very same text', async () => {
      await open(editor.openFile('table.md'));
      editor.updateBuffer('table.md', 'draft');
      await open(editor.openFile('rich.md'));
      view().dispatch({ changes: { from: view().state.doc.length, insert: 'x' } });
      editor.updateBuffer('rich.md', view().state.doc.toString());
      editor.updateBuffer('table.md', view().state.doc.toString());
      editor.closeTabsUnder(null, 'rich.md');
      fixture.componentRef.setInput('paneId', TestBed.inject(PaneService).focusedId());
      await open(Promise.resolve());

      expect(editor.activePath()).toBe('table.md');
      expect(undo(view())).toBe(false);
    });

    it('what is typed before the next note is on the screen stays with the one that is', async () => {
      await open(editor.openFile('table.md'));
      const before = view().state.doc.toString();
      editor.newUntitled();
      fixture.componentRef.setInput('paneId', TestBed.inject(PaneService).focusedId());
      view().dispatch({ changes: { from: 0, insert: 'x' } }); // no render since: the view still holds table.md

      expect(editor.docFor('untitled.md')?.bufferContent).toBe('');
      expect(editor.docFor('table.md')?.bufferContent).toBe(`x${before}`);
    });

    it('undo goes on after another tab was shown, while the text is the same', async () => {
      await open(editor.openFile('table.md'));
      const before = view().state.doc.toString();
      view().dispatch({ changes: { from: before.length, insert: 'x' } });
      editor.updateBuffer('table.md', view().state.doc.toString());
      await open(editor.openFile('rich.md'));
      expect(undo(view())).toBe(false);
      await open(editor.openFile('table.md'));

      expect(undo(view())).toBe(true);
      expect(view().state.doc.toString()).toBe(before);
      expect(undo(view())).toBe(false);
    });

    it('a renamed note keeps its undo history', async () => {
      await open(editor.openFile('table.md'));
      view().dispatch({ changes: { from: view().state.doc.length, insert: 'x' } });
      editor.updateBuffer('table.md', view().state.doc.toString());
      editor.retargetTabs('table.md', 'board.md');
      editor.retargetTabs('board.md', 'desk.md');
      await open(Promise.resolve());

      expect(editor.activePath()).toBe('desk.md');
      expect(undo(view())).toBe(true);
    });

    it('a jump target wins', async () => {
      await open(editor.openFileAt('table.md', 3));

      expect(view().state.selection.main.head).toBe(view().state.doc.line(3).from);
    });
  });

  describe('caret memory (milestone 50)', () => {
    const surfaceView = (fx: ComponentFixture<Editor>) => {
      const surface = fx.debugElement.query(By.directive(MarkdownSurface))
        .componentInstance as MarkdownSurface;
      return surface.view!;
    };
    const settle = async (): Promise<void> => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    /** note.md is shown and clean; dirty it so the next open opens ALONGSIDE (ADR-0003). */
    const dirtyNote = (): void => {
      editor.updateBuffer('note.md', '# Title\n\nsome **bold** text with a caret');
    };

    it('restores the caret when switching away and back to an open tab', async () => {
      const view = surfaceView(fixture);
      view.dispatch({ selection: { anchor: 10 } });
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();
      expect(editor.activePath()).toBe('rich.md');

      await editor.openFile('note.md'); // already open -- activates the tab
      await settle();

      expect(view.state.selection.main.head).toBe(10);
    });

    it('an explicit reveal (a link / search hit line) still wins over the caret', async () => {
      const view = surfaceView(fixture);
      view.dispatch({ selection: { anchor: 10 } });
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();

      await editor.openFileAt('note.md', 2);
      await settle();

      expect(view.state.selection.main.head).toBe(view.state.doc.line(2).from);
    });

    it('clamps a stale caret (the buffer shrank) to the document length', async () => {
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();
      editor.recordCaret('note.md', { head: 9999, scrollTop: 0 });

      await editor.openFile('note.md');
      await settle();

      const view = surfaceView(fixture);
      expect(view.state.selection.main.head).toBe(view.state.doc.length);
    });

    /**
     * jsdom has no layout: fixed metrics so the restore's clamp is testable,
     * and no scroll snapshot -- its line arithmetic needs real heights -- so
     * the remembered raw offset is what these specs see restored.
     */
    function mockScroller(view: EditorView): HTMLElement {
      const scroller = view.scrollDOM;
      vi.spyOn(view, 'scrollSnapshot').mockImplementation(() => {
        throw new Error('no layout');
      });
      Object.defineProperty(scroller, 'scrollHeight', { value: 2000, configurable: true });
      Object.defineProperty(scroller, 'clientHeight', { value: 400, configurable: true });
      return scroller;
    }

    const nextFrame = (): Promise<void> =>
      new Promise((resolve) => requestAnimationFrame(() => resolve()));

    it('restores the exact scroll offset, not just a visible caret', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 400;
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();
      expect(scroller.scrollTop).toBe(0); // the fresh load showed the top

      await editor.openFile('note.md');
      await settle();
      await nextFrame();
      await nextFrame();

      expect(scroller.scrollTop).toBe(400);
      expect(view.state.selection.main.head).toBe(10);
    });

    describe('a tab switch is one paint (D-183)', () => {
      /** No animation frame ever runs: what the spec sees is what the first paint would show. */
      const holdFrames = (): void => {
        vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
      };
      afterEach(() => vi.restoreAllMocks());

      it('the remembered viewport is in place before the first frame', async () => {
        const view = surfaceView(fixture);
        const scroller = mockScroller(view);
        view.dispatch({ selection: { anchor: 10 } });
        scroller.scrollTop = 400;
        dirtyNote();
        await editor.openFile('rich.md');
        await settle();
        holdFrames();

        await editor.openFile('note.md');
        await settle();

        expect(view.state.doc.toString()).toContain('with a caret');
        expect(view.state.selection.main.head).toBe(10);
        expect(scroller.scrollTop).toBe(400);
      });

      it("the leaving view's scroll snapshot is remembered and handed back to the view on the way in", async () => {
        const view = surfaceView(fixture);
        dirtyNote();
        await editor.openFile('rich.md');
        await settle();
        const anchor = editor.caretFor('note.md')?.anchor;
        expect(anchor).toBeDefined();
        holdFrames();
        const dispatch = vi.spyOn(view, 'dispatch');

        await editor.openFile('note.md');
        await settle();

        expect(dispatch).toHaveBeenCalledWith({ effects: anchor });
      });

      it('leaves no layout measurement for a later frame', async () => {
        const view = surfaceView(fixture);
        const scroller = mockScroller(view);
        scroller.scrollTop = 400;
        dirtyNote();
        await editor.openFile('rich.md');
        await settle();
        holdFrames();
        const surface = fixture.debugElement.query(By.directive(MarkdownSurface)).componentInstance as MarkdownSurface;
        const settled = vi.spyOn(surface, 'settleLayout');

        await editor.openFile('note.md');
        await settle();

        // Once with the restore, once after the render that brought the surface its inputs.
        expect(settled.mock.calls.length).toBeGreaterThanOrEqual(2);
        const read = vi.fn(() => null);
        view.requestMeasure({ read });
        surface.settleLayout();
        expect(read).toHaveBeenCalledTimes(1);
      });

      it('a first open is measured with its load too: nothing waits for a frame', async () => {
        const view = surfaceView(fixture);
        dirtyNote();
        holdFrames();
        const surface = fixture.debugElement.query(By.directive(MarkdownSurface)).componentInstance as MarkdownSurface;
        const settled = vi.spyOn(surface, 'settleLayout');

        await editor.openFile('rich.md'); // never shown before: no viewport to restore
        await settle();

        expect(view.state.doc.toString()).toBe(editor.docFor('rich.md')?.bufferContent);
        expect(settled.mock.calls.length).toBeGreaterThanOrEqual(2);
      });

      it('the switch swaps the state of the one view: the editor is not rebuilt', async () => {
        const view = surfaceView(fixture);
        const dom = view.dom;
        dirtyNote();

        await editor.openFile('rich.md');
        await settle();
        await editor.openFile('note.md');
        await settle();

        expect(surfaceView(fixture)).toBe(view);
        expect(compiled().querySelector('.cm-editor')).toBe(dom);
        expect(dom.isConnected).toBe(true);
      });
    });

    it('restores the scroll even when the caret never left offset 0', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      expect(view.state.selection.main.head).toBe(0); // caret untouched
      scroller.scrollTop = 400; // scroll-only browsing
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();

      await editor.openFile('note.md');
      await settle();
      await nextFrame();
      await nextFrame();

      expect(scroller.scrollTop).toBe(400);
      expect(view.state.selection.main.head).toBe(0);
    });

    it('rolls back the browser’s scroll-to-caret after the restore', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 400;
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();

      await editor.openFile('note.md');
      await settle();
      expect(scroller.scrollTop).toBe(400); // restored with the switch
      await nextFrame(); // guard frame 1: nothing moved, nothing to do
      expect(scroller.scrollTop).toBe(400);
      // The focused editor makes the browser scroll the caret into view --
      // a frame late, exactly the production interference.
      scroller.scrollTop = 26;
      await nextFrame(); // guard frame 2: the remembered viewport must win

      expect(scroller.scrollTop).toBe(400);
      expect(view.state.selection.main.head).toBe(10);
    });

    it('stops guarding after its frames: a later scroll is the user’s', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      scroller.scrollTop = 400;
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();
      await editor.openFile('note.md');
      await settle();
      await nextFrame();
      await nextFrame();
      await nextFrame();

      scroller.scrollTop = 120;
      await nextFrame();
      await nextFrame();

      expect(scroller.scrollTop).toBe(120);
    });

    it('an in-place reload corrects the raw offset against the caret’s rendered position (estimates cancel out)', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      // Capture: the caret sat 100px into the viewport. After the reload
      // the raw offset leaves it at 70px -- the correction must scroll by
      // the delta (400 -> 370), not keep the raw 400. This is the mechanism
      // that absorbs CodeMirror's height ESTIMATES after a full replace (a
      // tab switch restores from the view's scroll snapshot instead, D-183).
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 400;
      window.dreyApi = {
        ...window.dreyApi,
        saveNote: (request: NoteSaveRequest) =>
          Promise.resolve({
            path: request.path,
            content: `${request.body}\n\nappended by the save`,
            modifiedMs: 3,
          }),
      } as DreyApi;
      editor.updateBuffer('note.md', '# Title\n\nsome **bold** text with a caret');
      const coords = vi
        .spyOn(view, 'coordsAtPos')
        .mockReturnValueOnce({ top: 100, bottom: 116, left: 0, right: 10 })
        .mockReturnValue({ top: 70, bottom: 86, left: 0, right: 10 });
      await editor.save();
      await settle();
      await nextFrame();
      await nextFrame();

      expect(view.state.doc.toString()).toContain('appended by the save');
      expect(scroller.scrollTop).toBe(370);
      expect(view.state.selection.main.head).toBe(10);
      coords.mockRestore();
    });

    it('a reveal cancels the scroll restore -- the target line wins', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 400;
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();

      await editor.openFileAt('note.md', 2);
      await settle();
      await nextFrame();

      // The remembered offset never lands -- not even for the first paint
      // (D-183): the reveal is the whole jump.
      expect(scroller.scrollTop).not.toBe(400);
      expect(view.state.selection.main.head).toBe(view.state.doc.line(2).from);
    });

    it('keeps the caret for a CLEAN tab that was replaced and reopened', async () => {
      const view = surfaceView(fixture);
      view.dispatch({ selection: { anchor: 10 } });
      // note.md stays clean -- rich.md REPLACES its tab instead of opening
      // alongside (milestone 32). The caret memory must outlive that.
      await editor.openFile('rich.md');
      await settle();
      expect(editor.docFor('note.md')).toBeNull();

      await editor.openFile('note.md'); // fresh open -- caret from the session memory
      await settle();

      expect(surfaceView(fixture).state.selection.main.head).toBe(10);
    });

    it('focuses the editor when switching back, so typing lands in the document', async () => {
      const view = surfaceView(fixture);
      view.dispatch({ selection: { anchor: 10 } });
      dirtyNote();
      await editor.openFile('rich.md');
      await settle();

      await editor.openFile('note.md'); // activates the tab -- no click into the editor
      await settle();

      const cmEl = cm();
      expect(cmEl.contains(document.activeElement)).toBe(true);
      expect(view.state.selection.main.head).toBe(10);
    });

    it('lands the caret only in the focused pane: a column that shows another document because the band moved does not focus itself (D-194)', async () => {
      dirtyNote(); // a clean tab is replaced by the next open; the band is to hold both documents
      await openRich(); // rich.md in its own band pane; the fixture follows the caret there
      const panes = TestBed.inject(PaneService);
      const other = panes.band().find((id) => id !== panes.focusedId())!; // the first document's pane
      const surface = fixture.debugElement.query(By.directive(MarkdownSurface)).componentInstance as MarkdownSurface;
      const focus = vi.spyOn(surface, 'focus');

      // The band moved: this column now shows the other pane's document while he works in the focused one.
      fixture.componentRef.setInput('paneId', other);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(panes.focusedId()).not.toBe(other);
      expect(focus).not.toHaveBeenCalled(); // typing stays where he works
    });

    it('records the caret when the pane is destroyed, so a remount restores it', async () => {
      const view = surfaceView(fixture);
      view.dispatch({ selection: { anchor: 12 } });
      fixture.destroy();

      const second = TestBed.createComponent(Editor);
      second.componentRef.setInput('paneId', 'p1');
      await second.whenStable();
      second.detectChanges();

      expect(surfaceView(second).state.selection.main.head).toBe(12);
    });

    it('an in-place save reload (the frontmatter bump) keeps the viewport', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view);
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 400;
      // The save pipeline rewrites the body (every save of a frontmattered
      // note bumps `updated:`) -- the renderer adopts the bump, and the
      // effect reloads the SAME tab in place. The full replace must not
      // cost the user their viewport.
      window.dreyApi = {
        ...window.dreyApi,
        saveNote: (request: NoteSaveRequest) =>
          Promise.resolve({
            path: request.path,
            content: `---\nupdated: 2026-10-09T16:00:00\n---\n${request.body}`,
            modifiedMs: 3,
          }),
      } as DreyApi;
      editor.updateBuffer('note.md', '# Title\n\nsome **bold** text with a caret');
      await editor.save();
      await settle();
      await nextFrame();
      await nextFrame();

      expect(view.state.doc.toString()).toContain('updated: 2026-10-09'); // the bump landed
      expect(view.state.selection.main.head).toBe(10);
      expect(scroller.scrollTop).toBe(400);
    });

    it('a pinned-bottom save keeps following the tail instead of restoring', async () => {
      const view = surfaceView(fixture);
      const scroller = mockScroller(view); // 2000 tall, 400 visible -> bottom is 1600
      view.dispatch({ selection: { anchor: 10 } });
      scroller.scrollTop = 1600; // pinned at the bottom
      window.dreyApi = {
        ...window.dreyApi,
        saveNote: (request: NoteSaveRequest) =>
          Promise.resolve({
            path: request.path,
            content: `---\nupdated: 2026-10-09T16:00:00\n---\n${request.body}`,
            modifiedMs: 3,
          }),
      } as DreyApi;
      editor.updateBuffer('note.md', '# Title\n\nsome **bold** text with a caret');
      await editor.save();
      await settle();
      await nextFrame();
      await nextFrame();

      // Stick-to-bottom is the right destination here -- the restore chain
      // must stay out of the way (the streamed search summary rides this).
      expect(scroller.scrollTop).toBe(scroller.scrollHeight);
      expect(view.state.selection.main.head).toBe(10);
    });
  });

  it('keeps the document intact across mode swaps', async () => {
    editor.setViewMode('source');
    fixture.detectChanges();
    editor.setViewMode('live');
    fixture.detectChanges();
    editor.setViewMode('view');
    fixture.detectChanges();
    editor.setViewMode('source');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(cmText()).toContain('# Title');
    expect(cmText()).toContain('**bold**');
  });

  it('the app-wide save command saves and leaves the mode unchanged', async () => {
    // Ctrl+S is registered by `App` on the keybinding registry now, not by
    // the editor host -- wire the same command here and fire the chord.
    const keys = TestBed.inject(KeybindingService);
    let savePromise: Promise<void> = Promise.resolve();
    keys.register({
      id: 'note.save',
      label: 'Save',
      keybinding: 'Mod+S',
      run: () => {
        savePromise = editor.save();
      },
    });

    editor.updateBuffer('note.md', '# Title\n\nsome **bold** text edited');
    fixture.detectChanges();

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
    await savePromise; // the save is serialized now -- await it explicitly
    await fixture.whenStable();
    fixture.detectChanges();

    expect(editor.isDirty()).toBe(false);
    expect(editor.viewMode()).toBe('live');
  });

  it('starts a new timestamped entry on a quick-capture request', async () => {
    editor.setViewMode('source');
    editor.requestNewDailyEntry();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(cmText()).toMatch(/## \d{2}:\d{2}/);
    expect(editor.isDirty()).toBe(true);
  });

  it('inserts capture-input text under a fresh timestamp heading', async () => {
    editor.setViewMode('source');
    editor.requestNewDailyEntry('- [ ] call the marina #sailing');
    fixture.detectChanges();
    await fixture.whenStable();

    expect(editor.bufferContent()).toMatch(/\n## \d{2}:\d{2}\n- \[ \] call the marina #sailing\n$/);
    expect(editor.isDirty()).toBe(true);
  });

  describe('stale request claims (files stay untouched without a user edit)', () => {
    /**
     * Consumes a request in the mounted editor, then simulates opening
     * another file -- which remounts `app-editor` in a real pane -- and
     * asserts the fresh instance does NOT re-apply the consumed request
     * (the stale `## HH:mm` bug).
     */
    async function remountOnOtherFile(): Promise<void> {
      await editor.openFile('rich.md');
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.destroy();

      const second = TestBed.createComponent(Editor);
      second.componentRef.setInput('paneId', 'p1');
      await second.whenStable();
      second.detectChanges();
    }

    it('a consumed quick-capture request never reaches a freshly mounted editor', async () => {
      editor.requestNewDailyEntry();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(editor.bufferContent()).toMatch(/## \d{2}:\d{2}/);

      await remountOnOtherFile();

      expect(editor.activePath()).toBe('rich.md');
      expect(editor.bufferContent()).toBe(RICH);
      expect(editor.isDirty()).toBe(false);
    });

    it('a consumed insert request never reaches a freshly mounted editor', async () => {
      editor.requestInsertText('hello');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(editor.bufferContent()).toContain('hello');

      await remountOnOtherFile();

      expect(editor.activePath()).toBe('rich.md');
      expect(editor.bufferContent()).toBe(RICH);
    });
  });
});

describe('Editor chrome (meta bar)', () => {
  /**
   * The meta bar's right cluster: dirty state shows in the save button
   * alone (no spelled-out word). This describe needs a config-serving API
   * so `SettingsService` holds a real config.
   */
  let fixture: ComponentFixture<Editor>;
  let editor: EditorService;

  beforeEach(async () => {
    const fakeApi: Partial<DreyApi> = {
      getConfig: () => Promise.resolve(normalizeAppConfig({})),
      changeConfig: () => Promise.resolve(normalizeAppConfig({})),
      readVaultFile: () =>
        Promise.resolve({ content: '# Title\n\nsome **bold** text', modifiedMs: 1 }),
      writeVaultFile: () => Promise.resolve(2),
      saveNote: (request) =>
        Promise.resolve({ path: request.path, content: request.body, modifiedMs: 2 }),
    };
    window.dreyApi = fakeApi as DreyApi;

    await TestBed.configureTestingModule({ imports: [Editor] }).compileComponents();
    await TestBed.inject(SettingsService).load();
    editor = TestBed.inject(EditorService);
    await editor.openFile('note.md');

    fixture = TestBed.createComponent(Editor);
    fixture.componentRef.setInput('paneId', 'p1');
    followCaret(editor, () => fixture);
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.removeItem('drey.editor');
  });

  const compiled = () => fixture.nativeElement as HTMLElement;

  it('dirty state lives in the Save pill alone -- no spelled-out "Unsaved"', () => {
    expect(compiled().querySelector('.actions .save')).toBeNull();
    expect(compiled().querySelector('.unsaved')).toBeNull();

    editor.updateBuffer('note.md', '# Title\n\nsome **bold** text edited');
    fixture.detectChanges();

    expect(compiled().querySelector('.actions .save')).not.toBeNull();
    expect(compiled().querySelector('.unsaved')).toBeNull();
  });

  describe("a plugin's line in the meta bar (SDK 1.68), with the formatting strip pinned or not", () => {
    /** Texts of a plugin that is not there: the base ships none for this line. */
    beforeAll(() =>
      i18n.registerCatalog('plugin_line', {
        'plugin_line.action': 'Build',
        'plugin_line.analysing': 'Analyzing',
        'plugin_line.not_started_plain': 'Not started',
        'plugin_line.off_analysing': 'Build: the analysis is running',
        'plugin_line.proposal': 'Proposal ready',
        'plugin_line.proposal_tickets': '{count, plural, one {# ticket} other {# tickets}}',
      }),
    );
    afterAll(() => i18n.unregisterCatalog('plugin_line'));

    const line = { labelKey: 'plugin_line.analysing', button: { labelKey: 'plugin_line.action', run: () => undefined } };

    async function setLine(): Promise<void> {
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      TestBed.inject(MetaBarItemsService).set('plugin', 'v1', 'lined.md', line);
      fixture.detectChanges();
    }

    it('gets a row of its own under the bar while the strip is pinned', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(true);
      await setLine();

      expect(compiled().querySelector('.chrome:not(.chrome-lines) > .meta-item')).toBeNull();
      expect(compiled().querySelectorAll('.chrome-lines .meta-item')).toHaveLength(1);
    });

    it('stays in the bar when the strip is not pinned, and shows no row at all without a line', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(false);
      fixture.detectChanges();
      expect(compiled().querySelector('.chrome-lines')).toBeNull();
      await setLine();

      expect(compiled().querySelector('.chrome-lines')).toBeNull();
      expect(compiled().querySelectorAll('.chrome:not(.chrome-lines) > .meta-item')).toHaveLength(1);
    });

    it('draws the button at the bar\'s right end, icon-only with its label as title and name — the text stays after the path (req-679)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(false);
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      let ran = 0;
      TestBed.inject(MetaBarItemsService).set('plugin', 'v1', 'lined.md', { labelKey: 'plugin_line.analysing', button: { labelKey: 'plugin_line.action', icon: 'hammer', primary: true, run: () => void ran++ } });
      fixture.detectChanges();

      const action = compiled().querySelector<HTMLButtonElement>('.actions button.icon-btn.meta-action.primary')!;
      expect(action.getAttribute('aria-label')).toBe('Build');
      expect(action.getAttribute('title')).toBe('Build');
      expect(action.querySelector('app-icon')).not.toBeNull();
      expect(compiled().querySelector('.meta-item button')).toBeNull();
      expect(compiled().querySelector('.meta-item-text')?.textContent).toContain('Analyzing');
      action.click();
      expect(ran).toBe(1);
    });

    it('a line with only a button leaves no text after the path (req-679)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(true);
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      TestBed.inject(MetaBarItemsService).set('plugin', 'v1', 'lined.md', { labelKey: '', button: { labelKey: 'plugin_line.action', icon: 'hammer', run: () => undefined } });
      fixture.detectChanges();

      expect(compiled().querySelector('.chrome-lines')).toBeNull();
      expect(compiled().querySelectorAll('.actions .meta-action')).toHaveLength(1);
    });

    it('a busy line carries the activity light, a problem line the danger class (req-684)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(false);
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      const items = TestBed.inject(MetaBarItemsService);
      items.set('plugin', 'v1', 'lined.md', { labelKey: 'plugin_line.analysing', tone: 'busy' });
      fixture.detectChanges();
      expect(compiled().querySelector('.meta-item .meta-item-led')).not.toBeNull();
      expect(compiled().querySelector('.meta-item.problem')).toBeNull();

      items.set('plugin', 'v1', 'lined.md', { labelKey: 'plugin_line.not_started_plain', tone: 'problem' });
      fixture.detectChanges();
      expect(compiled().querySelector('.meta-item.problem')).not.toBeNull();
      expect(compiled().querySelector('.meta-item-led')).toBeNull();

      items.set('plugin', 'v1', 'lined.md', { labelKey: 'plugin_line.analysing' });
      fixture.detectChanges();
      expect(compiled().querySelector('.meta-item.problem')).toBeNull();
      expect(compiled().querySelector('.meta-item-led')).toBeNull();
    });

    it('a link follows the text as a button that runs, then the tail message (req-684)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(false);
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      let opened = 0;
      TestBed.inject(MetaBarItemsService).set('plugin', 'v1', 'lined.md', {
        labelKey: 'plugin_line.proposal',
        params: { count: 7 },
        link: { text: 'T-0012', run: () => void opened++ },
        tailKey: 'plugin_line.proposal_tickets',
      });
      fixture.detectChanges();

      const link = compiled().querySelector<HTMLButtonElement>('.meta-item .meta-item-link')!;
      expect(link.textContent?.trim()).toBe('T-0012');
      expect(compiled().querySelector('.meta-item-text')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Proposal ready · T-0012 · 7 tickets');
      link.click();
      expect(opened).toBe(1);
    });

    it('a disabled action is drawn disabled with its sentence as title and does not run (req-684)', async () => {
      TestBed.inject(EditorPrefsService).toolbar.set(false);
      await editor.openFile('lined.md', 'v1');
      fixture.detectChanges();
      let ran = 0;
      TestBed.inject(MetaBarItemsService).set('plugin', 'v1', 'lined.md', {
        labelKey: '',
        button: { labelKey: 'plugin_line.action', disabledKey: 'plugin_line.off_analysing', icon: 'hammer', primary: true, run: () => void ran++ },
      });
      fixture.detectChanges();

      const action = compiled().querySelector<HTMLButtonElement>('.actions button.meta-action')!;
      expect(action.disabled).toBe(true);
      expect(action.classList.contains('primary')).toBe(false);
      expect(action.getAttribute('title')).toBe('Build: the analysis is running');
      expect(action.getAttribute('aria-label')).toBe('Build');
      action.click();
      expect(ran).toBe(0);
    });
  });
});
