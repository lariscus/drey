// @vitest-environment jsdom
import { undo } from '@codemirror/commands';

import { createMarkdownView, MarkdownViewHandle } from '../create-view';
import { setEditorFocus } from './editor-focus';
import { hasCellRect, tableClip } from './table-cell-select';

/**
 * req-596: a click on a rendered table cell opens an input with the cell's
 * raw source; a commit writes the one cell back as one transaction, and the
 * keys walk the table.
 */
const TABLE = ['| Topic | Owner |', '| --- | --- |', '| [[Q3 plan]] | Anna |'].join('\n');
const DOC = `Intro\n\n${TABLE}\n\nAfter`;

let parent: HTMLElement;
let handle: MarkdownViewHandle;

function cell(row: number, col: number): HTMLTableCellElement {
  const rows = handle.view.contentDOM.querySelectorAll('.lp-table tr');
  return (rows[row] as HTMLTableRowElement).cells[col];
}

function click(el: Element): void {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
}

function input(): HTMLInputElement | null {
  return handle.view.contentDOM.querySelector<HTMLInputElement>('.lp-cell-input');
}

function key(name: string, opts: KeyboardEventInit = {}): void {
  input()?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...opts }));
}

beforeEach(() => {
  parent = document.createElement('div');
  document.body.append(parent);
  handle = createMarkdownView({ parent, doc: DOC, mode: 'live', editable: true });
});

afterEach(() => {
  handle.destroy();
  parent.remove();
});

describe('table cell editor', () => {
  it('opens on a click with the raw source of the cell', () => {
    click(cell(1, 0));
    expect(input()?.value).toBe('[[Q3 plan]]');
  });

  it('opens also when the caret came into the table while the button was down', () => {
    const target = cell(1, 1);
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    handle.view.dispatch({ selection: { anchor: DOC.indexOf('| Topic') + 1 }, effects: setEditorFocus.of(true) });
    expect(target.isConnected).toBe(false);
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
    expect(input()?.value).toBe('Anna');
    expect(handle.view.state.doc.toString()).toBe(DOC);
  });

  it('commits one cell on Tab, opens the next and undoes as one step', () => {
    click(cell(1, 0));
    input()!.value = 'Q4 | plan';
    key('Tab');
    expect(handle.view.state.doc.toString()).toBe(DOC.replace('| [[Q3 plan]] |', '| Q4 \\| plan |'));
    expect(input()?.value).toBe('Anna');
    key('Escape');
    expect(input()).toBeNull();
    undo(handle.view);
    expect(handle.view.state.doc.toString()).toBe(DOC);
  });

  it('drops the change on Escape', () => {
    click(cell(0, 1));
    input()!.value = 'Lead';
    key('Escape');
    expect(handle.view.state.doc.toString()).toBe(DOC);
    expect(cell(0, 1).textContent).toBe('Owner');
  });

  it('adds a row on Tab in the last cell', () => {
    click(cell(1, 1));
    key('Tab');
    expect(handle.view.state.doc.toString()).toBe(DOC.replace('| Anna |', '| Anna |\n|  |  |'));
    expect(input()?.value).toBe('');
  });

  it('opens nothing in a read-only surface', () => {
    handle.destroy();
    handle = createMarkdownView({ parent, doc: DOC, mode: 'live', editable: false });
    click(cell(1, 0));
    expect(input()).toBeNull();
  });

  it('selects a cell rectangle on a drag across cells and copies it as Markdown, HTML and tabs', () => {
    cell(0, 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    cell(1, 1).dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    cell(1, 1).dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(input()).toBeNull();
    expect(hasCellRect(handle.view)).toBe(true);
    expect(cell(1, 1).classList.contains('lp-cell-sel')).toBe(true);
    const clip = tableClip(handle.view, DOC.indexOf('| Topic'));
    expect(clip?.markdown).toBe('| Owner |\n| --- |\n| Anna |');
    expect(clip?.tsv).toBe('Owner\nAnna');
    expect(clip?.html).toBe('<table><tr><th>Owner</th></tr><tr><td>Anna</td></tr></table>');
  });
});
