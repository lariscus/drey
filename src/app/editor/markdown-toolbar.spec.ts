import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';

import { ToolbarContributionsService } from '../plugin-host';
import { MarkdownToolbar } from './markdown-toolbar';
import { ToolbarAction } from '@markdown-surface/toolbar-commands';
import { BASE_ITEMS, ICON_WIDTH, type ToolbarDocumentRow } from './toolbar-items';
import { stripWidth } from './toolbar-overflow';

/**
 * The formatting toolbar (req-468, board *Editor toolbar*): three groups --
 * marks · paragraph · insert -- and the one … menu (Formatting above
 * Document); buttons that do not fit move into … by priority.
 */
describe('MarkdownToolbar', () => {
  let fixture: ComponentFixture<MarkdownToolbar>;
  let actions: ToolbarAction[];

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const barIds = (): string[] => [...host().querySelectorAll('.strip > button')].map((b) => b.getAttribute('data-item') ?? '');
  const barShape = (): string[] =>
    [...host().querySelectorAll('.strip > *')].map((el) => (el.classList.contains('divider') ? '|' : (el.getAttribute('data-item') ?? '')));
  const button = (id: string): HTMLButtonElement => host().querySelector(`[data-item="${id}"]`) as HTMLButtonElement;
  const menuRows = (): string[] =>
    [...host().querySelectorAll('.menu > button, .menu > .menu-label, .menu > .menu-sep')].map((el) =>
      el.classList.contains('menu-sep') ? '—' : (el.querySelector('.lbl')?.textContent ?? el.textContent ?? '').trim(),
    );
  const clickRow = (label: string): void => {
    const row = [...host().querySelectorAll<HTMLButtonElement>('.menu > button')].find((b) => (b.querySelector('.lbl')?.textContent ?? '').trim() === label);
    row!.click();
    fixture.detectChanges();
  };
  const click = (id: string): void => {
    button(id).click();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MarkdownToolbar] }).compileComponents();
    fixture = TestBed.createComponent(MarkdownToolbar);
    actions = [];
    fixture.componentInstance.action.subscribe((a) => actions.push(a));
    fixture.detectChanges();
  });

  it('draws the three groups with separators and … last, every button icon-only with its name', () => {
    expect(barShape()).toEqual(['bold', 'italic', 'strike', 'colour', 'code', '|', 'paragraph', 'bullet', 'ordered', 'quote', '|', 'link', 'table']);
    expect(host().lastElementChild?.previousElementSibling?.getAttribute('data-item') ?? button('more').getAttribute('data-item')).toBe('more');
    for (const b of host().querySelectorAll<HTMLButtonElement>('.strip > button.icon-btn, .more')) {
      expect(b.title).not.toBe('');
      expect(b.getAttribute('aria-label')).toBe(b.title);
      expect((b.textContent ?? '').trim()).toBe('');
    }
    expect(button('table').getAttribute('aria-label')).toBe('Table');
  });

  it('a direct button emits its action at once', () => {
    click('bold');
    click('ordered');
    click('quote');
    click('link');
    expect(actions).toEqual([
      { kind: 'wrap', marker: '**' },
      { kind: 'list', style: 'ordered' },
      { kind: 'quote' },
      { kind: 'link' },
    ]);
  });

  it('the paragraph picker names the caret line and offers headings and callouts', () => {
    const line = signal('## Layout');
    fixture.componentRef.setInput('currentLine', () => line());
    fixture.detectChanges();
    expect(button('paragraph').textContent?.trim()).toBe('Heading 2');
    line.set('plain');
    fixture.detectChanges();
    expect(button('paragraph').textContent?.trim()).toBe('Body text');
    click('paragraph');
    expect(menuRows()).toEqual(['Body text', 'Heading 1', 'Heading 2', 'Heading 3', '—', 'Callout', 'Note', 'Tip', 'Important', 'Warning', 'Caution']);
    clickRow('Heading 1');
    expect(actions).toEqual([{ kind: 'heading', level: 1 }]);
  });

  it('text colour opens the one picker under its button', () => {
    click('colour');
    expect(host().querySelector('.colour-menu app-text-colour-picker')).not.toBeNull();
  });

  it('the table button opens the size grid', () => {
    click('table');
    const cells = host().querySelectorAll<HTMLButtonElement>('.grid .cell');
    expect(cells).toHaveLength(25);
    cells[7].click(); // row 2, col 3
    expect(actions).toEqual([{ kind: 'table', rows: 2, cols: 3 }]);
  });

  it('… tells the host each time it opens, not when it closes (req-678: the plugin rows are read afresh)', () => {
    let opened = 0;
    fixture.componentInstance.moreOpened.subscribe(() => (opened += 1));
    click('more');
    click('more');
    click('more');
    expect(opened).toBe(2);
  });

  it('… is no taller than the room under its trigger, so its last row stays inside the window (D-297)', () => {
    vi.spyOn(button('more'), 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 100, 28, 28));
    click('more');
    const menu = host().querySelector<HTMLElement>('.more-menu')!;
    expect(menu.style.top).toBe('132px');
    expect(menu.style.maxHeight).toBe(`${window.innerHeight - 132 - 8}px`);
  });

  it('… holds Formatting above Document, with the rare commands', () => {
    const run = vi.fn();
    const rows: ToolbarDocumentRow[] = [
      { label: 'Export as PDF…', icon: 'file-text', key: '', run },
      { label: 'Line numbers', icon: null, key: 'Ctrl G', checked: true, run },
    ];
    fixture.componentRef.setInput('documentRows', rows);
    fixture.componentRef.setInput('toolbarToggle', true);
    fixture.detectChanges();
    click('more');
    expect(menuRows()).toEqual([
      'Formatting',
      'Clear formatting',
      'Code block',
      'Horizontal rule',
      'Decrease indent',
      'Increase indent',
      'Task list',
      'More text formats',
      'Insert',
      'Formatting toolbar',
      '—',
      'Document',
      'Export as PDF…',
      'Line numbers',
    ]);
    clickRow('Increase indent');
    expect(actions).toEqual([{ kind: 'indent', dir: 'more' }]);
    click('more');
    clickRow('Export as PDF…');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('narrow: C goes first, then B, an emptied group takes its separator, and … keeps the bar order', () => {
    fixture.componentRef.setInput('fill', true);
    fixture.componentInstance.setAvailableWidth(10_000);
    fixture.detectChanges();
    expect(barIds()).toContain('table');

    // The buttons are 28 px (req-727): the strip is 434, without Table 404, without Link 374.
    fixture.componentInstance.setAvailableWidth(410);
    fixture.detectChanges();
    expect(barIds()).not.toContain('table');
    expect(barIds()).toContain('link');

    fixture.componentInstance.setAvailableWidth(270);
    fixture.detectChanges();
    expect(barShape()).toEqual(['bold', 'italic', 'colour', '|', 'paragraph', 'bullet', 'ordered']);
    click('more');
    expect(menuRows().slice(0, 8)).toEqual(['Formatting', 'Strikethrough', 'Inline code', '—', 'Blockquote', '—', 'Link', 'Table']);
    clickRow('Strikethrough');
    expect(actions).toEqual([{ kind: 'wrap', marker: '~~' }]);
    click('more');
    clickRow('Table');
    expect(host().querySelectorAll('.grid .cell')).toHaveLength(25);
  });

  it('narrower than the A buttons: they move into … too, from the right end, and … stays (D-113)', () => {
    fixture.componentRef.setInput('fill', true);
    fixture.componentInstance.setAvailableWidth(120);
    fixture.detectChanges();
    expect(barShape()).toEqual(['bold', 'italic', 'colour']);
    click('more');
    expect(menuRows().slice(0, 9)).toEqual(['Formatting', 'Strikethrough', 'Inline code', '—', 'Paragraph style', 'Bullet list', 'Numbered list', 'Blockquote', '—']);
    click('more');

    fixture.componentInstance.setAvailableWidth(0);
    fixture.detectChanges();
    expect(barIds()).toEqual([]);
    expect(button('more')).not.toBeNull();
    click('more');
    expect(menuRows().slice(0, 3)).toEqual(['Formatting', 'Bold', 'Italic']);
  });

  it('with the toolbar hidden every button is in … and the bar is empty', () => {
    fixture.componentRef.setInput('stripShown', false);
    fixture.componentRef.setInput('toolbarToggle', false);
    fixture.detectChanges();
    expect(barIds()).toEqual([]);
    click('more');
    expect(menuRows().slice(0, 4)).toEqual(['Formatting', 'Bold', 'Italic', 'Strikethrough']);
    expect(menuRows()).toContain('Paragraph style');
    clickRow('Formatting toolbar');
    expect(host().querySelector('.menu')).toBeNull();
  });

  it('*Formatting toolbar* in … prints the chord the host hands in beside its check (req-728)', () => {
    fixture.componentRef.setInput('toolbarToggle', false);
    fixture.componentRef.setInput('toolbarToggleKey', 'Ctrl F1');
    fixture.detectChanges();
    click('more');
    const row = host().querySelector('.toolbar-toggle') as HTMLButtonElement;
    expect(row.getAttribute('role')).toBe('menuitemcheckbox');
    expect(row.getAttribute('aria-checked')).toBe('false');
    expect(row.querySelector('.key')?.textContent).toBe('Ctrl F1');
    fixture.componentRef.setInput('toolbarToggleKey', '');
    fixture.detectChanges();
    expect(host().querySelector('.toolbar-toggle .key')).toBeNull();
  });

  it('counts an icon button as wide as the stylesheet draws it (28 px, `--icon-btn`) and asks the row for the A buttons\' true width', () => {
    expect(ICON_WIDTH).toBe(28); // `shared/edges-guard.spec.ts` holds the token to the same number
    expect(stripWidth(BASE_ITEMS)).toBe(434);
    expect(stripWidth(BASE_ITEMS.filter((item) => item.priority === 'A'))).toBe(269);

    fixture.componentRef.setInput('fill', true);
    fixture.detectChanges();
    expect(host().style.getPropertyValue('--strip-basis')).toBe('269px');
    // Hidden, the strip keeps no room for them.
    fixture.componentRef.setInput('stripShown', false);
    fixture.detectChanges();
    expect(host().style.getPropertyValue('--strip-basis')).toBe('0px');
  });

  it('without formatting (View mode) … holds only Document, and no rows means no …', () => {
    fixture.componentRef.setInput('formatting', false);
    fixture.componentRef.setInput('documentRows', [{ label: 'Save as…', icon: null, key: '', run: () => undefined }]);
    fixture.detectChanges();
    expect(barIds()).toEqual([]);
    click('more');
    expect(menuRows()).toEqual(['Document', 'Save as…']);
    fixture.componentRef.setInput('documentRows', []);
    fixture.detectChanges();
    expect(button('more')).toBeNull();
  });

  it('More text formats and Insert open where … was', () => {
    fixture.componentRef.setInput('imagesEnabled', true);
    fixture.detectChanges();
    click('more');
    clickRow('More text formats');
    expect(menuRows()).toEqual(['Highlight', 'Superscript', 'Subscript']);
    clickRow('Highlight');
    click('more');
    clickRow('Insert');
    expect(menuRows()).toEqual(['Image…', 'Emoji…', 'Footnote', 'Inline math', 'Math block']);
    expect(actions).toEqual([{ kind: 'highlight' }]);
  });

  it('a plugin button is an Insert row by default', () => {
    let ran = 0;
    let done = 0;
    fixture.componentInstance.done.subscribe(() => (done += 1));
    TestBed.inject(ToolbarContributionsService).register([{ icon: 'shapes', title: 'Insert diagram', run: () => (ran += 1) }]);
    fixture.detectChanges();
    click('more');
    clickRow('Insert');
    clickRow('Insert diagram');
    expect(ran).toBe(1);
    expect(done).toBe(1);
  });

  it('a bar-placed plugin button joins the insert group and mounts its popover', () => {
    let disposed = 0;
    let close: () => void = () => undefined;
    TestBed.inject(ToolbarContributionsService).register([
      {
        icon: 'file-text',
        title: 'Insert template',
        placement: 'bar',
        popover: (mount, closePopover) => {
          close = closePopover;
          mount.textContent = 'picker';
          return () => (disposed += 1);
        },
      },
    ]);
    fixture.detectChanges();
    expect(barIds().slice(-3)).toEqual(['link', 'table', 'plugin-0']);
    expect(button('plugin-0').getAttribute('aria-label')).toBe('Insert template');
    click('plugin-0');
    TestBed.tick();
    expect(host().querySelector('.plugin-pop')?.textContent).toBe('picker');
    close();
    fixture.detectChanges();
    TestBed.tick();
    expect(host().querySelector('.plugin-pop')).toBeNull();
    expect(disposed).toBe(1);
  });

  it('switches plugin buttons off on a surface without a document', () => {
    TestBed.inject(ToolbarContributionsService).register([
      { icon: 'file-text', title: 'Insert template', placement: 'bar', popover: () => () => undefined },
      { icon: 'shapes', title: 'Insert diagram', run: () => undefined },
    ]);
    fixture.componentRef.setInput('pluginButtons', false);
    fixture.detectChanges();
    expect(barIds()).not.toContain('plugin-0');
    click('more');
    clickRow('Insert');
    expect(menuRows()).not.toContain('Insert diagram');
  });
});
