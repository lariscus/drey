// @vitest-environment jsdom
import { StateEffect } from '@codemirror/state';
import { placesBetween } from '../../../../shared/change-blocks';
import { createMarkdownView, type MarkdownViewHandle } from '../create-view';
import type { SurfaceMode } from '../engine';
import { tableClip } from '../live-preview/table-cell-select';
import { changesView, showChanges, type ChangesMode } from './index';

/** Old and new in place: words in a line, a block's old text above it, rows, columns and cells of a table. */
const LABELS = { before: 'Before', now: 'Now', added: 'New', removed: 'Removed', undo: (column: string | null) => (column === null ? 'Undo this change' : `Undo ${column}`) };

let parent: HTMLElement;
let handle: MarkdownViewHandle | null = null;
let undone: string[] = [];

beforeEach(() => {
  parent = document.createElement('div');
  document.body.append(parent);
  undone = [];
});

afterEach(() => {
  handle?.destroy();
  handle = null;
  parent.remove();
});

function open(before: string, now: string, shown: ChangesMode | null = 'changes', mode: SurfaceMode = 'live'): HTMLElement {
  handle = createMarkdownView({ parent, doc: now, mode, editable: true });
  handle.view.dispatch({ effects: StateEffect.appendConfig.of(changesView({ labels: LABELS, onUndo: (id) => undone.push(id) })) });
  set(before, shown);
  return handle.view.contentDOM;
}

function set(before: string, mode: ChangesMode | null): void {
  const view = handle!.view;
  showChanges(view, mode === null ? null : { places: placesBetween(before, view.state.doc.toString()), mode });
}

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const texts = (root: ParentNode, selector: string): string[] => [...root.querySelectorAll(selector)].map((element) => element.textContent);
const table = (...rows: string[]): string => `Oben.\n\n| Jahr | Reise | Bemerkung |\n|---|---|---|\n${rows.join('\n')}\n\nUnten.\n`;

const LONG_OLD = 'Mit dem Auto, das war die Fahrt, wo unterwegs der Reifen kaputt ging';
const LONG_NEW = 'Anreise bequem, Panne hinter Rostock, viel Wind';

describe('changes in the text', () => {
  it('strikes the old words out before the new ones and leaves the text as it is', () => {
    const now = 'Unsere Reisen seit 2021, damit wir nichts vergessen.\n';
    const dom = open('Unsere Reisen der letzten Jahre, damit wir nichts vergessen.\n', now);
    expect(texts(dom, 'del')).toEqual(['der letzten Jahre']);
    expect(texts(dom, 'ins')).toEqual(['seit 2021']);
    expect(dom.querySelector('del')!.compareDocumentPosition(dom.querySelector('ins')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(handle!.getDoc()).toBe(now);
  });

  it('shows a paragraph with other words in full above the new one', () => {
    const dom = open(`# Ideen\n\n${LONG_OLD} **ganz** schlimm.\n`, `# Ideen\n\n${LONG_NEW}.\n`);
    expect(texts(dom, '.cm-change-box small')).toEqual(['Before', 'Now']);
    expect(dom.querySelector('.cm-change-box-old .cm-change-body')!.textContent).toBe(`${LONG_OLD} ganz schlimm.`);
    expect(dom.querySelector('.cm-change-box-old strong')!.textContent).toBe('ganz');
    expect(texts(dom, '.cm-line.cm-change-now')).toEqual([`${LONG_NEW}.`]);
  });

  it('tints a new block and draws a removed one where it stood', () => {
    const dom = open('Erster.\n\nZweiter Absatz geht.\n\nDritter.\n', 'Erster.\n\nDritter.\n\nEin neuer kommt dazu.\n');
    expect(texts(dom, '.cm-change-gone')).toEqual(['Zweiter Absatz geht.']);
    expect(texts(dom, '.cm-line.cm-change-added')).toEqual(['Ein neuer kommt dazu.']);
    expect(dom.querySelector('.cm-change-block')!.nextElementSibling!.textContent).toBe('Dritter.');
  });

  it('draws nothing but the names of the places in the result', () => {
    const before = table(`| 2021 | Rügen | ${LONG_OLD} |`);
    const now = `${table(`| 2021 | Rügen | ${LONG_NEW} |`, '| 2022 | Bern | Neu |')}\nNoch einer.\n`;
    const plain = open(now, now, null).cloneNode(true) as HTMLElement;
    handle!.destroy();
    const dom = open(before, now, 'result').cloneNode(true) as HTMLElement;
    expect(dom.querySelectorAll('[data-change]')).toHaveLength(3);
    dom.querySelectorAll('[data-change]').forEach((element) => element.removeAttribute('data-change'));
    expect(dom.innerHTML).toBe(plain.innerHTML);
  });

  it('loads no picture and follows no link of the old text', () => {
    const dom = open(`${LONG_OLD} ![Karte](https://example.test/x.png) [dort](https://example.test).\n`, `${LONG_NEW}.\n`);
    const old = dom.querySelector('.cm-change-box-old')!;
    expect(old.querySelector('img, a[href]')).toBeNull();
    expect(old.textContent).toContain('Karte dort');
  });

  it('keeps what he types: it moves the marks and is none itself', () => {
    const now = 'Unsere Reisen seit 2021, damit wir nichts vergessen.\n';
    const dom = open('Unsere Reisen der letzten Jahre, damit wir nichts vergessen.\n', now);
    handle!.view.dispatch({ changes: { from: now.indexOf('2021') + 4, insert: ' oder so' } });
    expect(texts(dom, 'ins')).toEqual(['seit 2021']);
    expect(texts(dom, 'del')).toEqual(['der letzten Jahre']);
    expect(dom.querySelector('.cm-line')!.textContent).toContain('seit 2021 oder so,');
  });

  it('leaves the marks where they are when the text is written again as a whole, a line longer', () => {
    const now = 'Eins ist hier.\n\nZwei bleibt.\n\nDrei ist neu.\n';
    const dom = open('Eins ist da.\n\nZwei bleibt.\n\nDrei ist alt.\n', now);
    const { view } = handle!;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: now.replace('Zwei bleibt.', 'Zwei bleibt.\n\nVon mir.') } });
    expect(texts(dom, 'ins')).toEqual(['hier', 'neu']);
    expect(texts(dom, 'del')).toEqual(['da', 'alt']);
  });

  it('shows both texts of a frontmatter, which may be folded, and a diagram under its old source', () => {
    const dom = open('---\ntitle: Alt\n---\n\n$$\na\n$$\n', '---\ntitle: Neu\n---\n\n$$\nb\n$$\n');
    expect(texts(dom, '.cm-change-of-frontmatter .cm-change-body')).toEqual(['---\ntitle: Alt\n---', '---\ntitle: Neu\n---']);
    expect(dom.querySelector('.cm-change-of-math .cm-change-box-label')).not.toBeNull();
  });
});

describe('changes in a drawn table', () => {
  it('marks words in a cell, other words as old above new, and tints a new row', () => {
    const dom = open(
      table('| 2021 | Weißensee | Fünf Tage im kleinen Hotel am See |', `| 2022 | Rügen | ${LONG_OLD} |`),
      table('| 2021 | Weißensee | Fünf Tage im großen Hotel am See |', `| 2022 | Rügen | ${LONG_NEW} |`, '| 2023 | Lissabon | Schön |'),
    );
    const rows = [...dom.querySelectorAll('tr')];
    expect(texts(rows[1]!, 'del')).toEqual(['kleinen']);
    expect(texts(rows[1]!, 'ins')).toEqual(['großen']);
    expect(texts(rows[2]!, '.cm-change-body')).toEqual([LONG_OLD, LONG_NEW]);
    expect(rows[3]!.className).toBe('cm-change-row-added');
    expect(dom.querySelectorAll('tr[data-change]')).toHaveLength(3);
  });

  it('puts removed rows back where they stood, also the first and the last', () => {
    const dom = open(table('| 1 | a | b |', '| 2 | c | d |', '| 3 | e | f |', '| 4 | g | h |'), table('| 2 | c | d |', '| 3 | e | f |'));
    expect(texts(dom, 'tr')).toEqual(['\nJahr\nReise\nBemerkung\n', '1ab', '\n2\nc\nd\n', '\n3\ne\nf\n', '4gh']);
    expect(texts(dom, 'tr.cm-change-row-gone')).toEqual(['1ab', '4gh']);
    expect(dom.querySelector('.cm-change-gone')).toBeNull();
  });

  it('draws a new and a removed column beside the others and names them on their buttons', async () => {
    const before = '| A | B | C |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n';
    const dom = open(before, '| A | C | D |\n|---|---|---|\n| 1 | 3 | x |\n| 4 | 6 | y |\n');
    expect(texts(dom, '.cm-change-col-gone')).toEqual(['B', '2', '5']);
    expect(texts(dom, '.cm-change-col-added')).toEqual(['D', 'x', 'y']);
    expect([...dom.querySelectorAll('tr')[1]!.cells].map((cell) => cell.textContent)).toEqual(['1', '2', '3', 'x']);
    expect(dom.querySelector('.cm-change-col-added [role="img"]')!.getAttribute('aria-label')).toBe('New');
    await frame();
    expect([...parent.querySelectorAll<HTMLElement>('.cm-change-undo')].map((button) => button.title)).toEqual(['Undo B', 'Undo D']);
  });

  it('shows the whole old table above one that has little in common with it', () => {
    const dom = open('| A | B |\n|---|---|\n| 1 | 2 |\n', '| X | Y | Z |\n|---|---|---|\n| 7 | 8 | 9 |\n');
    expect(dom.querySelector('.cm-change-box-old table')!.textContent).toContain('A');
    expect(dom.querySelector('.lp-table')!.className).toContain('cm-change-table-now');
  });

  it('keeps cell editing and copying on the text of now', () => {
    const dom = open(table('| 1 | a | b |', `| 2 | c | ${LONG_OLD} |`), table(`| 2 | c | ${LONG_NEW} |`));
    const cell = dom.querySelector('.cm-change-box-new')!;
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    expect(dom.querySelector<HTMLInputElement>('.lp-cell-input')!.value).toBe(LONG_NEW);
    dom.querySelector('.lp-cell-input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const clip = tableClip(handle!.view, handle!.getDoc().indexOf('| Jahr'))!;
    expect(clip.tsv).toBe(`Jahr\tReise\tBemerkung\n2\tc\t${LONG_NEW}`);
    expect(clip.html).not.toContain('cm-change');
  });

  it('draws the places into the raw source of the table in Source mode', () => {
    const dom = open(table('| 1 | Fünf Tage im kleinen Hotel | b |', '| 2 | c | d |'), table('| 1 | Fünf Tage im großen Hotel | b |'), 'changes', 'source');
    expect(texts(dom, 'del')).toEqual(['kleinen']);
    expect(texts(dom, 'ins')).toEqual(['großen']);
    expect(texts(dom, '.cm-change-gone')).toEqual(['| 2 | c | d |']);
  });

  it('draws a renamed, a realigned, a new and a removed column into the raw source, also while he types above it', () => {
    const now = 'Oben.\n\n| Ort | B | E |\n|---|:--|---|\n| 1 | 2 | x |\n| 4 | 5 | y |\n';
    const dom = open('Oben.\n\n| Stadt | B | C |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n', now, 'changes', 'source');
    const words = (): string[][] => ['Ort', ':--', ' 1 ', ' 4 '].map((row) => {
      const line = [...dom.querySelectorAll('.cm-line')].find((one) => one.textContent.includes(row))!;
      return [...line.querySelectorAll('del, ins')].map((part) => `${part.tagName} ${part.textContent}`);
    });
    const drawn = words();
    expect(drawn[0]).toEqual(expect.arrayContaining(['DEL Stadt', 'INS Ort', 'DEL | C', 'INS | E']));
    expect(drawn[1]).toEqual(expect.arrayContaining(['DEL ---', 'INS :--', 'DEL |---', 'INS |---']));
    expect(drawn[2]).toEqual(expect.arrayContaining(['DEL | 3', 'INS | x']));
    expect(drawn[3]).toEqual(expect.arrayContaining(['DEL | 6', 'INS | y']));
    handle!.view.dispatch({ changes: { from: 0, insert: 'Ganz ' } });
    expect(words()).toEqual(drawn);
  });
});

describe('beside the text', () => {
  it('has a bar or a sign at each place and a named button that takes it back, and keeps the keyboard there', async () => {
    const before = 'Eins ist da.\n\nZwei bleibt hier stehen.\n';
    open(before, 'Eins ist hier.\n\nZwei bleibt dort stehen.\n\nDrei.\n');
    await frame();
    const buttons = [...parent.querySelectorAll<HTMLButtonElement>('.cm-change-undo')];
    expect(buttons.map((button) => [button.title, button.getAttribute('aria-label')])).toEqual(Array(3).fill(['Undo this change', 'Undo this change']));
    expect(parent.querySelectorAll('.cm-change-bar:not([hidden])')).toHaveLength(2);
    expect(parent.querySelector('.cm-changes-margin .cm-change-sign:not([hidden])')!.getAttribute('aria-label')).toBe('New');
    buttons[0]!.focus();
    buttons[0]!.click();
    const { view } = handle!;
    expect(undone).toEqual([placesBetween(before, view.state.doc.toString())[0]!.id]);
    view.dispatch({ changes: { from: 0, to: 'Eins ist hier.'.length, insert: 'Eins ist da.' } });
    set(before, 'changes');
    await frame();
    expect(document.activeElement).toBe(parent.querySelectorAll('.cm-change-undo')[0]);
    expect(document.activeElement).toBe(buttons[1]);
  });

  it('shows no button in the result and nothing at all without changes', async () => {
    open('Eins ist da.\n', 'Eins ist hier.\n', 'result');
    await frame();
    expect(parent.querySelector('.cm-change-undo:not([hidden])')).toBeNull();
    expect(parent.querySelectorAll('.cm-change-bar:not([hidden])')).toHaveLength(1);
    set('', null);
    await frame();
    expect(parent.querySelector('.cm-changes-margin')!.childElementCount).toBe(0);
  });
});
