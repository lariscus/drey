// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
// eslint-disable-next-line @typescript-eslint/no-restricted-imports -- the spec reads the real catalog; the card itself only gets `t` from its host
import { i18n } from '../../../shared/i18n';
import type { DecisionCardCallbacks, DecisionCardView, QuestionAnswer } from '../../../shared/cards';
import { createDecisionCard } from './decision-card';

const VIEW: DecisionCardView = {
  key: 'q1',
  title: 'Which length does the profile show?',
  about: 'The profile has two values.',
  question: 'Which of the two should it show?',
  options: [{ label: 'Told' }, { label: 'Measured', reason: 'what others will see' }],
  recommended: 1,
};
const icon = (): Element => document.createElement('i');

function open(view: DecisionCardView, callbacks: DecisionCardCallbacks = {}, begun: QuestionAnswer | null = null) {
  const card = createDecisionCard(view, { t: i18n.t.bind(i18n), icon }, callbacks, begun);
  document.body.append(card.element);
  const field = card.element.querySelector('textarea')!;
  const write = (text: string): void => {
    field.value = text;
    field.dispatchEvent(new Event('input'));
  };
  return { card, field, write, on: () => [...card.element.querySelectorAll('.dc-option.on')].map((row) => row.querySelector('.dc-label')!.firstChild!.textContent) };
}

afterEach(() => document.body.replaceChildren());

describe('the card of a waiting question', () => {
  it('sends a pick together with his words, by the index of the asker', () => {
    const onChange = vi.fn();
    const { card, write, on } = open(VIEW, { onChange });
    expect(card.answer()).toBeNull();
    card.pick(1); // the recommended one stands first
    write('and say the unit');
    expect(on()).toEqual(['Measured']);
    expect(onChange).toHaveBeenLastCalledWith({ picks: [1], own: 'and say the unit' });
    card.pick(1);
    expect(card.answer()).toEqual({ picks: [], own: 'and say the unit' });
  });

  it('keeps his draft and the caret when the same question is drawn again, and drops them for another', () => {
    const { card, field, write } = open(VIEW);
    card.pick(2);
    write('half a sentence');
    field.focus();
    field.setSelectionRange(4, 4);
    card.update({ ...VIEW, about: 'The profile has two values that differ.' });
    expect(card.answer()).toEqual({ picks: [0], own: 'half a sentence' });
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(4);
    card.update({ ...VIEW, key: 'q2' }, { picks: [1] });
    expect(card.answer()).toEqual({ picks: [1] });
    expect(field.value).toBe('');
  });

  it('names the gaps of an incomplete question and still takes an answer', () => {
    const { card, write } = open({ key: 'q', title: 'A blue one', incomplete: { returns: 2, faults: [{ code: 'if_nothing_missing' }, { code: 'reason_missing', what: 'Told' }, { code: 'title_no_question' }] } });
    expect(card.element.querySelector('.dc-gaps span')!.textContent).toBe(
      'It was asked twice to complete the question. Missing: what happens if you do nothing and a reason for “Told”. Not right: the title asks nothing.',
    );
    write('Yes');
    expect(card.answer()).toEqual({ picks: [], own: 'Yes' });
  });

  it('puts answers with pictures side by side: a click on one shows it large and picks nothing, one that is gone says so', () => {
    const enlarge = vi.fn();
    const pictured = { ...VIEW, options: [{ ...VIEW.options![0]!, picture: 'drey-asset://v/asset/a.png' }, { ...VIEW.options![1]!, picture: 'drey-asset://v/asset/b.png' }, { label: 'Neither' }] };
    const card = createDecisionCard(pictured, { t: i18n.t.bind(i18n), icon, enlarge });
    const choices = [...card.element.querySelectorAll('.dc-options.has-pictures > .dc-choice')];
    expect(choices.map((choice) => choice.querySelector('img')?.alt)).toEqual(['Measured', 'Told', undefined]);
    choices[0]!.querySelector<HTMLElement>('.dc-picture')!.click();
    expect(enlarge).toHaveBeenCalledWith('drey-asset://v/asset/b.png');
    expect(card.answer()).toBeNull();
    choices[1]!.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(choices[1]!.textContent).toContain('This picture is no longer there.');
    choices[1]!.querySelector<HTMLElement>('.dc-option')!.click();
    expect(card.answer()).toEqual({ picks: [0] });
  });
});
