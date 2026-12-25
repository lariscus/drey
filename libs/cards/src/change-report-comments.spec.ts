// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkChange, parseChange } from '../../../shared/architecture-change';
import type { ChangeReportView } from '../../../shared/cards';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec reads the real catalog; the card itself only gets `t` from its host
import { i18n } from '../../../shared/i18n';
import { createChangeReport, type CommentedPart, type CommentPort } from './change-report';
import { drawnText, markWords, unmark, wordsIn } from './drawn-text';

const PAGE = '# Saving\n\nOne class writes.\n\n1. You never write twice.\n';
const viewOf = (rows: readonly string[], verdict = 'changes'): ChangeReportView => {
  const page = verdict === 'fits' ? [] : ['', '<!-- page: docs/a.md -->', '', '````markdown', PAGE.replace('One class', 'Two classes'), '````'];
  const text = ['# Saves wait', '', '### Architecture change', '', `- verdict: ${verdict}`, '- why: A save gives up.', ...(verdict === 'fits' ? [] : ['- asks: behaviour; false: "One class writes." in docs/a.md']), ...rows, ...page, '', '<!-- end of pages -->', ''].join('\n');
  return { key: 'p1', change: checkChange(parseChange(text), { unread: 'there is no reader' }, () => PAGE, ['docs/a.md']) };
};
const ROWS = ['- change: Saver.save: waits', '- new: Queue in src/save; decides: when; not: whether'];

function open(view: ChangeReportView, comments?: CommentPort) {
  const card = createChangeReport(view, { t: i18n.t.bind(i18n), icon: () => document.createElement('i'), ...(comments === undefined ? {} : { comments }) });
  document.body.append(card.element);
  return { card, buttons: () => [...card.element.querySelectorAll<HTMLElement>('.cr-comment')].map((one) => one.title) };
}

function port() {
  let parts: readonly CommentedPart[] = [];
  return { part: 'plan', drawn: vi.fn((now: readonly CommentedPart[]) => void (parts = now)), moved: vi.fn(), start: vi.fn(), parts: () => parts };
}

afterEach(() => document.body.replaceChildren());

describe('comments on the report of a planned change', () => {
  it('draws no button and nothing else without the option', () => {
    const { card, buttons } = open(viewOf(ROWS));
    expect(buttons()).toEqual([]);
    expect(card.element.innerHTML).not.toMatch(/cr-comment|<mark/);
    const taking = open(viewOf(ROWS), port()).card.element;
    taking.querySelectorAll('.cr-comment').forEach((one) => one.remove());
    const plain = (html: string): string => html.replace(/ ?cr-commentable/g, '').replace(/ class=""/g, '').replace(/cr-page-\d+|cr-\d+/g, '');
    expect(plain(taking.innerHTML)).toBe(plain(card.element.innerHTML));
  });

  it('has one button at every part, and tells its host which part and which words', () => {
    const own = port();
    const { card, buttons } = open(viewOf(ROWS), own);
    expect(buttons()).toEqual(own.parts().slice(0, -1).map(({ heading }) => `Comment on ${heading}`));
    expect(own.parts().map(({ part }) => part)).toEqual([...card.element.querySelectorAll<HTMLElement>('[data-part]')].map((row) => `plan/${row.dataset['part']}`).concat('plan/page:docs/a.md'));
    card.element.querySelector<HTMLElement>('[data-part="new"] .cr-comment')!.click();
    expect(own.start).toHaveBeenCalledWith('plan/new', card.element.querySelector('[data-part="new"] dd'));
  });

  it('has one at every changed passage of an open page, and at the one sentence of a plan that fits', () => {
    const own = port();
    const { card } = open(viewOf(ROWS), own);
    expect(card.element.querySelectorAll('.cr-page .cr-comment')).toHaveLength(0);
    card.element.querySelector<HTMLElement>('.cr-fold')!.click();
    expect(card.element.querySelectorAll('.cr-page .cr-comment')).toHaveLength(1);
    expect(own.parts().at(-1)!.isOpen).toBe(true);
    const fits = port();
    open(viewOf([], 'fits'), fits).card.element.querySelector<HTMLElement>('.cr-comment')!.click();
    expect(fits.start.mock.calls[0]![0]).toBe('plan/why');
  });

  it('gives its words by parts, as a comment quotes them, also those of a closed page', () => {
    const { card } = open(viewOf(ROWS), port());
    const texts = new Map(card.texts().map(({ part, text }) => [part, text]));
    expect(texts.get('plan/why')).toBe('A save gives up.\nNo longer true: “One class writes.”');
    expect(texts.get('plan/new')).toContain('Queue decides when. It does not decide whether.');
    expect(texts.get('plan/page:docs/a.md')).toContain('Two classes');
    const closed = texts.get('plan/page:docs/a.md');
    card.element.querySelector<HTMLElement>('.cr-fold')!.click();
    expect(new Map(card.texts().map(({ part, text }) => [part, text])).get('plan/page:docs/a.md')).toBe(closed);
  });
});

describe('the drawn words', () => {
  const root = (html: string): HTMLElement => {
    const node = document.createElement('div');
    node.innerHTML = html;
    document.body.append(node);
    return node;
  };

  it('reads blocks as lines, leaves controls out, and marks across elements without changing a word', () => {
    const node = root('<p>One <b>class</b> writes.<button class="cr-comment">x</button></p><p>Next.</p>');
    const before = node.innerHTML;
    const words = drawnText(node);
    expect(words.text).toBe('One class writes.\nNext.');
    const marks = markWords(words, 2, 15, 'c1', '');
    expect(marks.map((mark) => mark.textContent).join('')).toBe('e class write');
    expect(drawnText(node).text).toBe(words.text);
    unmark(marks);
    expect(node.innerHTML).toBe(before);
  });

  it('quotes what is selected in it, and nothing for a selection elsewhere', () => {
    const node = root('<p>One <b>class</b> writes.</p>');
    const range = document.createRange();
    range.setStart(node.querySelector('b')!.firstChild!, 0);
    range.setEnd(node.querySelector('p')!.lastChild!, 7);
    expect(wordsIn(drawnText(node), range)).toEqual({ quote: 'class writes', from: drawnText(node).text.indexOf('class writes') });
    expect(wordsIn(drawnText(root('<p>Other</p>')), range).quote).toBe('');
  });
});
