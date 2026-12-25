import { TestBed } from '@angular/core/testing';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { linkActivation } from '@markdown-surface/link-open';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { KeybindingService } from '../keybindings';
import { EditorContextMenu } from './editor-context-menu';
import { EditorContextMenuService } from './editor-context-menu.service';

/**
 * The context menu acts on what the click is on (req-468, board *Editor
 * toolbar*): the clipboard rows, then the table group in a table and the
 * link group on a link -- no formatting, no note actions. The one row that
 * is not an action on the click is its last: *Formatting toolbar* pins or
 * releases the note editor's strip (req-728).
 */
describe('EditorContextMenu', () => {
  let view: EditorView;
  let opened: string[];

  const rows = (): string[] =>
    [...document.querySelectorAll('.ctx-menu > *')].map((el) =>
      el.classList.contains('ctx-sep') ? '—' : (el.querySelector('.lbl')?.textContent ?? '').trim(),
    );
  const row = (label: string): HTMLButtonElement => findRow(label)!;
  const findRow = (label: string): HTMLButtonElement | undefined =>
    [...document.querySelectorAll<HTMLButtonElement>('.ctx-menu > button')].find(
      (b) => b.querySelector('.lbl')?.textContent?.trim() === label,
    );

  /** A pane editor's note (`pane`): the surface sits in an `app-editor` that names its document, as the menu's target reads it. */
  function openOn(
    doc: string,
    lineNo: number,
    selection?: { anchor: number; head: number },
    pane?: { doc: string; readOnly?: boolean },
  ): () => void {
    view?.destroy();
    opened = [];
    view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          markdown({ base: markdownLanguage }),
          linkActivation((href) => opened.push(href)),
          ...(pane?.readOnly === true ? [EditorState.readOnly.of(true)] : []),
        ],
      }),
      parent: document.body,
    });
    if (pane !== undefined) {
      const editor = document.createElement('app-editor');
      editor.setAttribute('data-drey-doc', pane.doc);
      document.body.append(editor);
      editor.append(view.dom);
    }
    ensureSyntaxTree(view.state, view.state.doc.length, 1000);
    if (selection !== undefined) {
      view.dispatch({ selection });
    }
    const fixture = TestBed.createComponent(EditorContextMenu);
    document.body.append(fixture.nativeElement as HTMLElement);
    const svc = TestBed.inject(EditorContextMenuService);
    svc.start();
    const line = view.contentDOM.querySelectorAll('.cm-line')[lineNo - 1];
    line.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 }));
    fixture.detectChanges();
    return () => fixture.detectChanges();
  }

  afterEach(() => {
    TestBed.inject(EditorContextMenuService).close();
    view?.destroy();
    document.body.innerHTML = '';
  });

  it('in plain text: the clipboard rows only, Cut and Copy disabled without a selection', () => {
    openOn('The phase is the directory.', 1);
    expect(rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all']);
    expect(row('Cut').disabled).toBe(true);
    expect(row('Paste').disabled).toBe(false);
  });

  it('in a table: insert rows and columns, then the deletions; a header has no row above it', () => {
    const doc = '| Phase | Folder |\n| --- | --- |\n| Inbox | 10-inbox |';
    openOn(doc, 3);
    expect(rows()).toEqual([
      'Cut', 'Copy', 'Paste', 'Select all', '—',
      'Insert row above', 'Insert row below', 'Insert column left', 'Insert column right', '—',
      'Delete row', 'Delete column', 'Delete table', '—',
      'Copy table', 'Copy as text with tabs',
    ]);
    row('Insert row below').click();
    expect(view.state.doc.toString()).toBe('| Phase | Folder |\n| --- | --- |\n| Inbox | 10-inbox |\n|  |  |');

    openOn(doc, 1);
    expect(row('Insert row above').disabled).toBe(true);
    expect(row('Delete row').disabled).toBe(true);
    row('Delete table').click();
    expect(view.state.doc.toString()).toBe('');
  });

  it('on a link: Open, Edit, Copy, Remove link', () => {
    openOn('[ADR-0076](docs/adr.md) for the format', 1);
    expect(rows().slice(4)).toEqual(['—', 'Open link', 'Edit link', 'Copy link', 'Remove link']);
    row('Open link').click();
    expect(opened).toEqual(['docs/adr.md']);

    openOn('[ADR-0076](docs/adr.md) for the format', 1);
    row('Edit link').click();
    const { from, to } = view.state.selection.main;
    expect(view.state.sliceDoc(from, to)).toBe('docs/adr.md');

    openOn('[ADR-0076](docs/adr.md) for the format', 1);
    row('Remove link').click();
    expect(view.state.doc.toString()).toBe('ADR-0076 for the format');
  });

  it('on a topic: its page and the search for it', () => {
    const run = vi.spyOn(TestBed.inject(KeybindingService), 'run').mockReturnValue(undefined as never);
    openOn('#garden is due', 1);
    expect(rows().slice(4)).toEqual(['—', 'Open #garden', 'Search for #garden']);
    row('Search for #garden').click();
    expect(run).toHaveBeenCalledWith('search.open', { tag: 'garden' });
  });

  it('carries no formatting actions and no note rows any more: in a pane editor the strip\'s row is the only one beyond the clipboard', () => {
    openOn('some selected text', 1, { anchor: 0, head: 4 });
    expect(rows().join('|')).not.toMatch(/Format|Link|Text color|Export as PDF/);

    openOn('some selected text', 1, { anchor: 0, head: 4 }, { doc: 'ticket.md' });
    expect(rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—', 'Formatting toolbar']);
  });

  describe("*Formatting toolbar*, the menu's last row (req-728)", () => {
    const NOTE = { doc: 'ticket.md' };
    const toolbar = 'Formatting toolbar';
    const stored = (): unknown => JSON.parse(localStorage.getItem('drey.editor') ?? '{}').toolbar;

    afterEach(() => {
      localStorage.removeItem('drey.editor');
    });

    it("is on the menu of a pane editor's note: unchecked while the strip is off; a click pins the strip, stores that and closes the menu", () => {
      const detect = openOn('The phase is the directory.', 1, undefined, NOTE);
      expect(rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—', toolbar]);
      const toggle = row(toolbar);
      expect(toggle.getAttribute('role')).toBe('menuitemcheckbox');
      expect(toggle.getAttribute('aria-checked')).toBe('false');
      expect(toggle.querySelector('.ck svg')).toBeNull();
      toggle.click();
      detect();
      expect(document.querySelector('.ctx-menu')).toBeNull();
      expect(TestBed.inject(EditorPrefsService).toolbar()).toBe(true);
      expect(stored()).toBe(true);
    });

    it("is checked while the strip is pinned and prints the keyboard command's chord; a click releases the strip", () => {
      TestBed.inject(KeybindingService).register({ id: 'editor.toggleFormattingToolbar', label: 'Show or hide formatting toolbar', keybinding: 'Mod+F1', run: () => undefined });
      TestBed.inject(EditorPrefsService).toolbar.set(true);
      openOn('The phase is the directory.', 1, undefined, NOTE);
      const toggle = row(toolbar)!;
      expect(toggle.getAttribute('aria-checked')).toBe('true');
      expect(toggle.querySelector('.ck svg')).toBeTruthy();
      expect(toggle.querySelector('.ctx-key')?.textContent).toBe('Ctrl F1');
      toggle.click();
      expect(TestBed.inject(EditorPrefsService).toolbar()).toBe(false);
      expect(stored()).toBe(false);
    });

    it('closes the menu after the group of what was clicked', () => {
      openOn('[ADR-0076](docs/adr.md) for the format', 1, undefined, NOTE);
      expect(rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—', 'Open link', 'Edit link', 'Copy link', 'Remove link', '—', toolbar]);
    });

    it("is not on the menu of a surface whose strip is not the preference's: a composer, a read-only view, a file that takes no formatting", () => {
      openOn('The phase is the directory.', 1);
      expect(rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all']);

      // View mode, the manual: a read-only surface changes nothing, the pin included.
      openOn('The phase is the directory.', 1, undefined, { doc: 'ticket.md', readOnly: true });
      expect(rows()).toEqual(['Copy', 'Select all']);

      openOn('{ "phase": "inbox" }', 1, undefined, { doc: 'phases.json' });
      expect(rows()).not.toContain(toolbar);
    });
  });
});
