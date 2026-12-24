// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { createMarkdownView, type MarkdownViewHandle } from '../create-view';
import { markdownDialect, type SurfaceMode } from '../engine';
import { livePreview } from './index';
import { tableClip } from './table-cell-select';

/**
 * req-597 on a drawn table: a formula cell shows its value, an error shows
 * `#ERR` with its reason, the cell editor shows the source, a row added to
 * an id column numbers itself, and a copy keeps the source as Markdown and
 * carries the values as HTML and tabs.
 */

const PLAN = [
  '| ID | Task | Hours | Rate | Cost |',
  '| --- | --- | --- | --- | --- |',
  '| 1 | Setup | 3 | 80 | =Hours*Rate |',
  '| 2 | Build | 5 | 90 | =Hours*Rate |',
  '|  | Total | =SUM(Hours) |  |  |',
].join('\n');
const BROKEN = ['| Task | Hours |', '| --- | --- |', '| Build | =Nope |', '| Test | =1/0 |'].join('\n');
const IDS = ['| ID | Task | Hours |', '| --- | --- | --- |', '| 1 | a | 3 |', '| 2 | b | 4 |'].join('\n');

let parent: HTMLElement;
let handle: MarkdownViewHandle;

function open(doc: string, mode: SurfaceMode = 'live'): MarkdownViewHandle {
  handle.destroy();
  handle = createMarkdownView({ parent, doc, mode, editable: mode !== 'view' });
  return handle;
}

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

beforeEach(() => {
  parent = document.createElement('div');
  document.body.append(parent);
  handle = createMarkdownView({ parent, doc: PLAN, mode: 'live', editable: true });
});

afterEach(() => {
  handle.destroy();
  parent.remove();
});

describe('table formulas on a drawn table', () => {
  it('show the value of each formula in its cell, like any other text', () => {
    expect(cell(1, 4).textContent).toBe('240');
    expect(cell(2, 4).textContent).toBe('450');
    expect(cell(3, 2).textContent).toBe('8');
    expect(cell(3, 4).textContent).toBe('');
    expect(cell(1, 4).title).toBe('');
    expect(cell(1, 4).className).toBe('');
    expect(cell(1, 1).textContent).toBe('Setup');
  });

  it('show #ERR for an error, with the reason as the title of the cell', () => {
    open(BROKEN);
    expect(cell(1, 1).textContent).toBe('#ERR');
    expect(cell(1, 1).classList.contains('lp-formula-error')).toBe(true);
    expect(cell(1, 1).title).toBe('Unknown column');
    expect(cell(2, 1).title).toBe('Division by zero');
    expect(cell(1, 0).textContent).toBe('Build');
    expect(cell(1, 0).classList.contains('lp-formula-error')).toBe(false);
  });

  it('take the reasons from the config of the surface', () => {
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: BROKEN,
        extensions: [
          markdownDialect(),
          livePreview({
            resolveImage: (): readonly string[] => [],
            tableFormulaMessages: {
              unknown_column: 'No such column',
              parse_error: 'Not a formula',
              division_by_zero: 'By zero',
              cycle: 'A loop',
            },
          }),
        ],
      }),
    });
    expect((view.contentDOM.querySelector('.lp-formula-error') as HTMLTableCellElement).title).toBe('No such column');
    view.destroy();
  });

  it('show the values in the read-only view mode too', () => {
    open(PLAN, 'view');
    expect(cell(3, 2).textContent).toBe('8');
    expect(cell(1, 4).textContent).toBe('240');
  });

  it('leave the source alone in Source mode', () => {
    open(PLAN, 'source');
    expect(handle.view.contentDOM.querySelector('.lp-table')).toBeNull();
    expect(handle.view.state.doc.toString()).toBe(PLAN);
  });

  it('open the cell editor on the source of the formula and put the value back', () => {
    click(cell(1, 4));
    expect(input()?.value).toBe('=Hours*Rate');
    input()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(input()).toBeNull();
    expect(cell(1, 4).textContent).toBe('240');
  });

  it('number a row that Tab adds to an id column, and open the cell after the id', () => {
    open(IDS);
    click(cell(2, 2));
    input()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(handle.view.state.doc.toString()).toBe(`${IDS}\n| 3 |  |  |`);
    expect(cell(3, 0).textContent).toBe('3');
    expect(input()?.value).toBe('');
    expect(input()?.closest('td')).toBe(cell(3, 1));
  });

  it('open the first cell when the id column is not the first', () => {
    open('| Task | Nr |\n| --- | --- |\n| a | 1 |');
    click(cell(1, 1));
    input()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(handle.view.state.doc.toString()).toBe('| Task | Nr |\n| --- | --- |\n| a | 1 |\n|  | 2 |');
    expect(input()?.closest('td')).toBe(cell(2, 0));
  });

  it('copy the source as Markdown and the values as HTML and as tabs', () => {
    const clip = tableClip(handle.view, PLAN.indexOf('| ID'));
    expect(clip?.markdown).toBe(PLAN);
    expect(clip?.html).toContain('<td>240</td>');
    expect(clip?.html).toContain('<td>450</td>');
    expect(clip?.html).not.toContain('Hours*Rate');
    expect(clip?.tsv).toContain('1\tSetup\t3\t80\t240');
    expect(clip?.tsv).toContain('\tTotal\t8\t\t');
  });

  it('copy an error as #ERR, without its reason', () => {
    open(BROKEN);
    const clip = tableClip(handle.view, 0);
    expect(clip?.markdown).toContain('| =Nope |');
    expect(clip?.html).toContain('<td>#ERR</td>');
    expect(clip?.html).not.toContain('Unknown column');
    expect(clip?.tsv).toContain('Build\t#ERR');
  });
});
