import { describe, expect, it } from 'vitest';
import type { Control } from '../../shared/controls';
import { isSame, isSearch, planOf, sendOf, type UsePlan } from './form-rule';

const control = (id: string, kind: Control['kind'], label: string, more: Partial<Control> = {}): Control => ({ id, kind, label, now: '', form: 0, off: false, secret: false, posts: false, ...more });
const DATE = control('c1', 'date', 'Date');
const ADULTS = control('c2', 'number', 'Adults', { now: '1' });
const SHOW = control('c3', 'button', 'Show sailings');
const plan = (controls: readonly Control[], fill: Record<string, string>, press: string | null): UsePlan =>
  planOf({ fill: Object.entries(fill).map(([one, value]) => ({ control: one, value })), press }, controls) as UsePlan;
const nothing = (): boolean => false;

describe('what a call may name', () => {
  it('is never a field for a password, a code or a payment, and never one that is not there', () => {
    const page = [control('c1', 'text', 'Card number', { secret: true }), control('c2', 'text', 'Name', { off: true }), SHOW];
    const fault = (fill: Record<string, string>, press: string | null = null): string => (plan(page, fill, press) as unknown as { fault: string }).fault;
    expect([fault({ c1: '1' }), fault({ c2: 'x' }), fault({ c9: 'x' }), fault({ c3: 'x' }), fault({}, 'c2'), fault({})]).toEqual(['secret', 'off', 'no-control', 'no-field', 'off', 'nothing']);
  });
});

describe('a search that goes out unasked', () => {
  const page = [DATE, ADULTS, SHOW];

  it('has only a date, a number, a choice, and a button that searches', () => {
    expect(isSearch(plan(page, { c1: '2027-07-03', c2: '2' }, 'c3'), nothing)).toBe(true);
    expect(isSearch(plan([DATE, control('c2', 'choice', 'From', { now: 'Pier' }), SHOW], { c1: '2027-07-03' }, 'c3'), nothing)).toBe(true);
  });

  it('is none with a field for free text, filled or not, with a secret one, or with a form that is posted', () => {
    const with_ = (other: Control, button = SHOW): boolean => isSearch(plan([DATE, other, button], { c1: '2027-07-03' }, 'c3'), () => true);
    expect(with_(control('c2', 'text', 'Name'))).toBe(false);
    expect(with_(control('c2', 'number', 'Card', { secret: true }))).toBe(false);
    expect(with_(ADULTS, { ...SHOW, posts: true })).toBe(false);
  });

  it.each(['Book now', 'Search and book', 'Buchen', 'Jetzt kaufen', 'Send', 'Zahlungspflichtig bestellen', 'Sign in', 'Continue', '', 'Weiter', 'Suche speichern'])('is none with the button "%s"', (label) => {
    expect(isSearch(plan([DATE, { ...SHOW, label }], { c1: '2027-07-03' }, 'c3'), nothing)).toBe(false);
  });

  it('takes only words and long numbers that he wrote himself', () => {
    const words = [control('c1', 'search', 'Search'), SHOW];
    expect(isSearch(plan(words, { c1: 'my account' }, 'c3'), nothing)).toBe(false);
    expect(isSearch(plan(words, { c1: 'island' }, 'c3'), (text) => text === 'island')).toBe(true);
    expect(isSearch(plan(page, { c2: '4400123456' }, 'c3'), nothing)).toBe(false);
  });

  it('is a button alone only where it turns the pages of a list', () => {
    const alone = (label: string): boolean => isSearch(plan([control('c1', 'button', label, { form: null })], {}, 'c1'), nothing);
    expect(['Show more', '3', 'Next page', 'Weitere Ergebnisse', 'Next', 'Choose', 'Delete', 'Search'].map(alone)).toEqual([true, true, true, true, false, false, false, false]);
  });
});

describe('what he is asked about', () => {
  it('is all that the form holds, also what nobody named', () => {
    const page = [DATE, ADULTS, control('c4', 'text', 'Phone'), control('c5', 'text', 'Elsewhere', { form: 1 }), SHOW];
    expect(sendOf(plan(page, { c1: '2027-07-03' }, 'c3'))).toEqual({
      fields: [{ label: 'Date', value: '2027-07-03', typed: true }, { label: 'Adults', value: '1', typed: false }, { label: 'Phone', value: '', typed: false }],
      button: 'Show sailings',
    });
  });

  it('is not the same any more once a value, a field or the button differs', () => {
    const before = plan([DATE, ADULTS, SHOW], { c1: '2027-07-03' }, 'c3');
    const after = (controls: Control[]): boolean => isSame(before, plan(controls, { c1: '2027-07-03' }, 'c3'));
    expect(after([DATE, ADULTS, SHOW])).toBe(true);
    expect(after([DATE, { ...ADULTS, now: '9' }, SHOW])).toBe(false);
    expect(after([DATE, ADULTS, { ...SHOW, label: 'Pay' }])).toBe(false);
    expect(after([DATE, ADULTS, control('c4', 'text', 'Phone'), SHOW])).toBe(false);
  });
});
