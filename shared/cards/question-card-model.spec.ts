import { describe, expect, it } from 'vitest';
import {
  EMPTY_DRAFT,
  answerLines,
  answerOf,
  canSend,
  orderedOptions,
  pickOption,
  shapeOf,
  typeOwn,
  type QuestionCardView,
} from './question-card-model';

/** req-895: the one question card's rules, without a DOM. */
const closed: QuestionCardView = {
  title: 'Several windows of one case file',
  text: 'The concept recognizes windows by title, but does not say what happens when several match.',
  options: [{ label: 'Only the newest window moves' }, { label: 'The tool asks each time' }, { label: 'All matching windows stack in the cell' }],
  recommended: { index: 2, reason: 'It keeps the grid rule simple.' },
};

describe('shapeOf', () => {
  it('reads closed, open and answered', () => {
    expect(shapeOf(closed)).toBe('closed');
    expect(shapeOf({ title: 'Name of the layout file' })).toBe('open');
    expect(shapeOf({ title: 'x', options: [] })).toBe('open');
    expect(shapeOf({ ...closed, answered: { picks: [0] } })).toBe('answered');
  });
});

describe('orderedOptions', () => {
  it('puts the recommended option first with its reason, the rest in the asker order', () => {
    expect(orderedOptions(closed)).toEqual([
      { index: 2, label: 'All matching windows stack in the cell', recommended: true, reason: 'It keeps the grid rule simple.' },
      { index: 0, label: 'Only the newest window moves', recommended: false },
      { index: 1, label: 'The tool asks each time', recommended: false },
    ]);
  });

  it('keeps the order when the first option is the recommended one, or none is', () => {
    expect(orderedOptions({ ...closed, recommended: { index: 0 } }).map((o) => o.index)).toEqual([0, 1, 2]);
    expect(orderedOptions({ ...closed, recommended: undefined }).map((o) => o.index)).toEqual([0, 1, 2]);
  });

  it('ignores a recommendation that names no option, and a blank reason', () => {
    expect(orderedOptions({ ...closed, recommended: { index: 7 } }).some((o) => o.recommended)).toBe(false);
    expect(orderedOptions({ ...closed, recommended: { index: 1, reason: '  ' } })[0]).toEqual({ index: 1, label: 'The tool asks each time', recommended: true });
  });
});

describe('the draft', () => {
  it('starts with nothing chosen, and Send off', () => {
    expect(answerOf(EMPTY_DRAFT)).toBeNull();
    expect(canSend(EMPTY_DRAFT)).toBe(false);
  });

  it('one answer: a pick replaces the pick before it', () => {
    const draft = pickOption(pickOption(EMPTY_DRAFT, 0, 'one'), 2, 'one');
    expect(answerOf(draft)).toEqual({ picks: [2] });
    expect(canSend(draft)).toBe(true);
  });

  it('several answers: picks toggle and stay in the asker order', () => {
    let draft = pickOption(EMPTY_DRAFT, 2, 'several');
    draft = pickOption(draft, 0, 'several');
    expect(answerOf(draft)).toEqual({ picks: [0, 2] });
    draft = pickOption(pickOption(draft, 0, 'several'), 2, 'several');
    expect(answerOf(draft)).toBeNull();
  });

  it('typing in the field chooses it; one answer lets the pick go', () => {
    const picked = pickOption(EMPTY_DRAFT, 1, 'one');
    const typed = typeOwn(picked, 'Ask once per session', 'one');
    expect(answerOf(typed)).toEqual({ picks: [], own: 'Ask once per session' });
    // A pick afterwards takes over; the words stay in the field but are no longer the answer.
    const repicked = pickOption(typed, 0, 'one');
    expect(repicked.own).toBe('Ask once per session');
    expect(answerOf(repicked)).toEqual({ picks: [0] });
  });

  it('several answers: the own words ride beside the picks', () => {
    const draft = typeOwn(pickOption(EMPTY_DRAFT, 1, 'several'), '  and log it  ', 'several');
    expect(answerOf(draft)).toEqual({ picks: [1], own: 'and log it' });
  });

  it('an emptied or blank field is no choice', () => {
    expect(canSend(typeOwn(EMPTY_DRAFT, '   ', 'one'))).toBe(false);
    expect(canSend(typeOwn(typeOwn(EMPTY_DRAFT, 'x', 'several'), '', 'several'))).toBe(false);
    // One answer: blanking the field keeps a pick it never replaced.
    expect(answerOf(typeOwn(pickOption(EMPTY_DRAFT, 1, 'one'), ' ', 'one'))).toEqual({ picks: [1] });
  });
});

describe('answerLines', () => {
  it('lists the picked labels in the asker order, then the own words', () => {
    expect(answerLines(closed, { picks: [2, 0], own: ' Ask me ' })).toEqual(['Only the newest window moves', 'All matching windows stack in the cell', 'Ask me']);
    expect(answerLines({ title: 'Open' }, { picks: [], own: 'layouts.json beside the tool' })).toEqual(['layouts.json beside the tool']);
    expect(answerLines(closed, { picks: [9] })).toEqual([]);
  });
});
