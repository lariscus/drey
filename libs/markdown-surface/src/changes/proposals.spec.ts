// @vitest-environment jsdom
import { StateEffect } from '@codemirror/state';
import { placesBetween, proposedUnits, type TextEdit } from '../../../../shared/change-blocks';
import { createMarkdownView, type MarkdownViewHandle } from '../create-view';
import type { SurfaceMode } from '../engine';
import { changesView, showChanges } from './index';
import { proposalsView, showProposals, type ShownProposal, type ShownQuestion } from './proposals';

/** Proposals in the text: the note stays the old side, the new words are drawn beside it with the reason and two buttons. */
const LABELS = { note: 'Now in the note', proposed: 'Proposed', accept: 'Accept', reject: 'Reject', take: 'Take this', takeGone: 'Gone', resolve: 'Resolve' };
const CHANGES = { before: 'Before', now: 'Now', added: 'New', removed: 'Removed', undo: () => 'Undo' };

let parent: HTMLElement;
let handle: MarkdownViewHandle | null = null;
let pressed: string[] = [];

beforeEach(() => {
  parent = document.createElement('div');
  document.body.append(parent);
  pressed = [];
});

afterEach(() => {
  handle?.destroy();
  handle = null;
  parent.remove();
});

function open(doc: string, mode: SurfaceMode = 'live'): HTMLElement {
  handle = createMarkdownView({ parent, doc, mode, editable: true });
  const press = (name: string) => (...args: (string | number)[]) => void pressed.push([name, ...args].join(' '));
  const proposals = proposalsView({ labels: LABELS, onAccept: press('accept'), onReject: press('reject'), onTake: press('take'), onResolve: press('resolve') });
  handle.view.dispatch({ effects: StateEffect.appendConfig.of([changesView({ labels: CHANGES, onUndo: () => undefined }), proposals]) });
  return handle.view.contentDOM;
}

/** The edit that turns the one `old` in the note into `insert`. */
function edit(old: string, insert: string): TextEdit {
  const from = handle!.getDoc().indexOf(old);
  return { from, to: from + old.length, insert };
}

function propose(edits: readonly TextEdit[], questions: readonly ShownQuestion[] = [], more: Partial<ShownProposal> = {}): void {
  const proposals = proposedUnits(handle!.getDoc(), edits).map(({ places }, index) => ({ id: `p${index}`, places, reason: `Weil ${index}.`, notice: null, takes: true, ...more }));
  showProposals(handle!.view, { proposals, questions });
}

const texts = (root: ParentNode, selector: string): string[] => [...root.querySelectorAll(selector)].map((element) => element.textContent);
const after = (first: Element, second: Element): boolean => (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const TABLE = '# Reisen\n\n| Jahr | Reise | Bemerkung |\n|---|---|---|\n| 2023 | Bern | Kurz. |\n| 2024 | Dolomiten | Zweite Etappe wegen Gewitter abgekürzt, sonst Traumwetter. Nächstes Mal früher buchen. |\n\nUnten.\n';

describe('proposals in the text', () => {
  it('strike the words that would go, put the new ones after them, and leave the note as it is', () => {
    const note = 'Unsere Reisen seit 2021, damit wir nichts vergessen.\n';
    const dom = open(note);
    propose([edit('seit 2021', 'der letzten Jahre')]);
    expect(texts(dom, '.cm-line del')).toEqual(['seit 2021']);
    expect(texts(dom, '.cm-line ins')).toEqual(['der letzten Jahre']);
    expect(after(dom.querySelector('del')!, dom.querySelector('ins')!)).toBe(true);
    expect(texts(dom, '.cm-proposal-why, .cm-proposal-btn')).toEqual(['Weil 0.', 'Accept', 'Reject']);
    expect(handle!.getDoc()).toBe(note);
  });

  it('show a paragraph with other words in the red box over the proposed one in the green box', () => {
    const dom = open('# Ideen\n\nAls Nächstes vielleicht wieder ans Wasser.\n\nEnde.\n');
    propose([edit('Als Nächstes vielleicht wieder ans Wasser.', 'Bis **März** buchen, nur Handgepäck mitnehmen.')]);
    expect(texts(dom, '.cm-change-box small')).toEqual(['Now in the note', 'Proposed']);
    expect(texts(dom, '.cm-line.cm-proposal-now')).toEqual(['Als Nächstes vielleicht wieder ans Wasser.']);
    expect(dom.querySelector('.cm-change-box-new strong')!.textContent).toBe('März');
    expect(after(dom.querySelector('.cm-proposal-now')!, dom.querySelector('.cm-change-box-new')!)).toBe(true);
  });

  it('show a block that would come and one that would go, each with its own buttons', () => {
    const dom = open('Erster.\n\nZweiter geht.\n\nDritter.\n');
    propose([edit('Zweiter geht.\n\n', ''), { from: handle!.getDoc().length, to: handle!.getDoc().length, insert: '\nVierter kommt.\n' }]);
    expect(texts(dom, '.cm-line.cm-proposal-now')).toEqual(['Zweiter geht.']);
    expect(texts(dom, '.cm-change-box-new .cm-change-body')).toEqual(['Vierter kommt.']);
    dom.querySelectorAll<HTMLButtonElement>('[data-act="accept"]')[1]!.click();
    dom.querySelectorAll<HTMLButtonElement>('[data-act="reject"]')[0]!.click();
    expect(pressed).toEqual(['accept p1', 'reject p0']);
  });

  it('stand inside the cell of a drawn table, with the reason and the buttons', () => {
    const dom = open(TABLE);
    propose([edit('Nächstes Mal früher buchen.', 'Hütten bis Ende Februar buchen.')]);
    const row = dom.querySelector('.lp-table tr[data-proposal="p0"]')!;
    expect(texts(row, 'td:last-child > del')).toEqual(['Nächstes Mal früher']);
    expect(texts(row, 'td:last-child > ins')).toEqual(['Hütten bis Ende Februar']);
    expect(texts(row, 'td:last-child .cm-proposal-btn')).toEqual(['Accept', 'Reject']);
    expect(dom.querySelector('.cm-proposal-foot-row')).toBeNull();
  });

  it('put the buttons of a short cell, of a new and of a removed row into a row below', () => {
    const dom = open(TABLE);
    propose([edit('| Bern |', '| Basel |')]);
    expect(texts(dom, '.lp-table tr')[2]).toContain('Accept');
    expect(dom.querySelectorAll('.cm-proposal-foot-row')).toHaveLength(1);
    propose([edit('| 2024 |', '| 2022 | Rügen | Wind. |\n| 2024 |')]);
    expect(texts(dom, '.cm-change-row-added td')).toEqual(['2022', 'Rügen', 'Wind.']);
    propose([edit('| 2023 | Bern | Kurz. |\n', '')]);
    expect(texts(dom, '.cm-proposal-row-gone td')).toEqual(['2023', 'Bern', 'Kurz.']);
    expect(dom.querySelector('.cm-proposal-row-gone')!.nextElementSibling!.className).toBe('cm-proposal-foot-row');
  });

  it('show the same in Source mode, in plain text', () => {
    const dom = open(TABLE, 'source');
    propose([edit('| Bern |', '| Basel |')]);
    expect([texts(dom, 'del'), texts(dom, 'ins')]).toEqual([['Bern'], ['Basel']]);
    expect(texts(dom, '.cm-proposal-btn')).toEqual(['Accept', 'Reject']);
  });

  it('show two proposals on one line, and a changed place under a proposal only by its name', () => {
    const now = 'Eins ist hier und zwei ist da.\n';
    const dom = open(now);
    const [one, two] = [edit('Eins', 'Erstens'), edit('zwei', 'zweitens')];
    const unit = (id: string, change: TextEdit): ShownProposal => ({ id, places: proposedUnits(now, [change])[0]!.places, reason: '', notice: null, takes: true });
    showChanges(handle!.view, { places: placesBetween('Eins war hier und zwei ist da.\n', now), mode: 'changes' });
    expect(texts(dom, 'del')).toEqual(['war']);
    showProposals(handle!.view, { proposals: [unit('a', one), unit('b', two)], questions: [] });
    expect(texts(dom, 'del')).toEqual(['Eins', 'zwei']);
    const line = dom.querySelector('.cm-line')!;
    expect([line.getAttribute('data-proposal'), line.hasAttribute('data-change')]).toEqual(['a b', true]);
  });

  it('offer only Reject where the text has changed, and say so', () => {
    const dom = open('Eins.\n');
    propose([edit('Eins', 'Zwei')], [], { takes: false, notice: 'The text has changed.' });
    expect(texts(dom, '.cm-proposal-notice')).toEqual(['The text has changed.']);
    expect(texts(dom, '.cm-proposal-btn')).toEqual(['Reject']);
  });

  it('move with his typing above them', () => {
    const dom = open('Eins.\n\nZwei da.\n');
    propose([edit('Zwei', 'Drei')]);
    handle!.view.dispatch({ changes: { from: 0, insert: 'Neu.\n\n' } });
    expect(texts(dom, 'del')).toEqual(['Zwei']);
  });
});

describe('a question in the text', () => {
  it('marks its passage and offers the answers under it', () => {
    const dom = open('Am günstigsten war Rügen 2023.\n');
    propose([], [{ id: 'q', from: 0, to: 30, text: 'Welches Jahr stimmt?', answers: [{ text: 'Im Satz: „2022“', takes: true }, { text: 'In der Tabelle: „2023“', takes: false }] }]);
    expect(texts(dom, '.cm-question-mark')).toEqual(['Am günstigsten war Rügen 2023.']);
    expect(texts(dom, '.cm-question-text')).toEqual(['Welches Jahr stimmt?']);
    const take = [...dom.querySelectorAll<HTMLButtonElement>('[data-act="take"]')];
    expect(take.map((button) => button.disabled)).toEqual([false, true]);
    take[0]!.click();
    dom.querySelector<HTMLButtonElement>('[data-act="resolve"]')!.click();
    expect(pressed).toEqual(['take q 0', 'resolve q']);
  });

  it('about a row of a drawn table marks the row and stands under the table', () => {
    const dom = open(TABLE);
    const from = TABLE.indexOf('Bern');
    propose([], [{ id: 'q', from, to: from + 4, text: 'Bern?', answers: [] }]);
    expect(texts(dom, '.cm-question-row td')).toEqual(['2023', 'Bern', 'Kurz.']);
    expect(after(dom.querySelector('.lp-table')!, dom.querySelector('.cm-question')!)).toBe(true);
  });
});
