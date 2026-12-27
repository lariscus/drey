import { describe, expect, it } from 'vitest';
import type { PageSend } from '../../../../shared/plugin-api/web-tabs';
import type { Beside, Besides, Control, Listed } from '../../shared/controls';
import { isFilled, isSame, isSearch, planOf, sendOf, type UsePlan } from './form-rule';

const SITE = 'https://ferries.example';
const control = (id: string, kind: Control['kind'], label: string, more: Partial<Control> = {}): Control => ({ id, kind, label, now: '', form: 0, off: false, secret: false, posts: false, ...more });
const DATE = control('c1', 'date', 'Date');
const ADULTS = control('c2', 'number', 'Adults', { now: '1' });
const SHOW = control('c3', 'button', 'Show sailings');
const listed = (controls: readonly Control[], more: Partial<Listed> = {}): Listed => ({ controls, besides: [], cut: [], ...more });
const planIn = (list: Listed, fill: readonly (readonly [string, string])[], press: string | null): ReturnType<typeof planOf> => planOf({ fill: fill.map(([one, value]) => ({ control: one, value })), press }, list);
const plan = (controls: readonly Control[], fill: Record<string, string>, press: string | null, more: Partial<Listed> = {}): UsePlan => planIn(listed(controls, more), Object.entries(fill), press) as UsePlan;
const beside = (kind: Beside['kind'], label: string, value = '', more: Partial<Beside> = {}): Beside => ({ id: `${label} 0`, kind, label, value, changed: false, mark: false, ...more });
const besides = (items: readonly Beside[], more: Partial<Besides> = {}): Partial<Listed> => ({ besides: [{ form: 0, to: SITE, posts: false, items, ...more }] });
const unasked = (one: UsePlan, own: (text: string) => boolean = () => false): boolean => isSearch(one, { own }, SITE);

it('a button in a list is named with its line, and is another one once the line is', () => {
  const button = (row: string): Control => control('c1', 'button', 'Delete', { row });
  const before = plan([button('Bicycle lock')], {}, 'c1');
  expect(sendOf(before, SITE).button).toBe('Delete, Bicycle lock');
  expect([isFilled(before, before), isFilled(before, plan([button('Sun cream')], {}, 'c1'))]).toEqual([true, false]);
  const sum = (row: string): UsePlan => plan([ADULTS, { ...button(row), label: 'Update' }], { c2: '2' }, 'c1');
  expect(isFilled(sum('1 euro'), { ...sum('2 euro'), form: [{ ...ADULTS, now: '2' }] })).toBe(true);
  // Filling it in marks it as filled in here.
  expect(isFilled(sum('1 euro'), { ...sum('2 euro'), form: [{ ...ADULTS, now: '2', touched: true }] })).toBe(true);
});

describe('what a call may name', () => {
  const faultIn = (list: Listed, fill: readonly (readonly [string, string])[], press: string | null = null): string | undefined => {
    const made = planIn(list, fill, press);
    return 'fault' in made ? made.fault : undefined;
  };

  it('is never a field for a password, a code or a payment, and never one that is not there', () => {
    const page = listed([control('c1', 'text', 'Card number', { secret: true }), control('c2', 'text', 'Name', { off: true }), SHOW]);
    expect([faultIn(page, [['c1', '1']]), faultIn(page, [['c2', 'x']]), faultIn(page, [['c9', 'x']]), faultIn(page, [['c3', 'x']]), faultIn(page, [], 'c2'), faultIn(page, [])]).toEqual(['secret', 'off', 'no-control', 'no-field', 'off', 'nothing']);
  });

  it('is each field once, and of choices that exclude each other one', () => {
    const page = listed([control('c1', 'text', 'Name'), control('c2', 'tick', 'One way', { group: 'way' }), control('c4', 'tick', 'Return', { group: 'way' })]);
    expect(faultIn(page, [['c1', 'from a note'], ['c1', 'Robin']])).toBe('twice');
    expect(faultIn(page, [['c2', 'yes'], ['c4', 'yes']])).toBe('twice');
  });

  it.each([['a zero width space', 'a\u200bb'], ['a tag character', 'a\u{e0041}'], ['a turn of direction', 'a\u202eb'], ['a tab', 'a\tb'], ['an empty Hangul letter', 'a\u3164'], ['another space', 'a\u00a0b'], ['a line break', 'a\nb']])('is no value with %s', (_what, value) => {
    expect(faultIn(listed([control('c1', 'text', 'Name')]), [['c1', value]])).toBe('unseen');
  });

  it('has lines only where the field has them', () => {
    expect(faultIn(listed([control('c1', 'text', 'Message', { lines: true })]), [['c1', 'a\nb']])).toBeUndefined();
  });

  it('is typed without the spaces and lines behind its last word', () => {
    const typed = (value: string): string | undefined => (planIn(listed([control('c1', 'text', 'Message', { lines: true })]), [['c1', value]], null) as UsePlan).fill[0]?.value;
    expect([typed('Robin  '), typed('Hello  \n\n Robin \n  \n')]).toEqual(['Robin', 'Hello\n\n Robin']);
  });

  it('is a choice by the words he reads, and a tick by yes or no', () => {
    const page = listed([control('c1', 'choice', 'Class', { options: ['Premium, 99 euro', 'Basic'] }), control('c2', 'tick', 'News', { now: 'yes' }), control('c4', 'tick', 'Return', { group: 'way', now: 'yes' })]);
    expect([faultIn(page, [['c1', '2']]), faultIn(page, [['c2', 'true']]), faultIn(page, [['c4', 'no']])]).toEqual(['no-option', 'bad-value', 'bad-value']);
    expect((planIn(page, [['c1', 'basic']], null) as UsePlan).fill[0]?.value).toBe('Basic');
  });

  it('is nothing of a form that the card cannot show in full', () => {
    expect(faultIn(listed([DATE, SHOW], { cut: [0] }), [['c1', '2027-07-03']], 'c3')).toBe('too-long');
    expect(faultIn(listed([DATE, { ...SHOW, long: true }]), [], 'c3')).toBe('too-long');
    expect(faultIn(listed([DATE, control('c4', 'text', 'Notes', { now: 'x'.repeat(20_001) }), SHOW]), [], 'c3')).toBe('too-long');
    expect(faultIn(listed([DATE, SHOW], { cut: [1] }), [['c1', '2027-07-03']], 'c3')).toBeUndefined();
  });
});

describe('a search that goes out unasked', () => {
  const page = [DATE, ADULTS, SHOW];

  it('has only a date, a number, a choice, and a button that searches', () => {
    expect(unasked(plan(page, { c1: '2027-07-03', c2: '2' }, 'c3'))).toBe(true);
    expect(unasked(plan([DATE, control('c2', 'choice', 'From', { now: 'Pier', options: ['Pier', 'Harbour'] }), SHOW], { c1: '2027-07-03', c2: 'Harbour' }, 'c3'))).toBe(true);
  });

  it('is none with a field for free text, filled or not, with a secret one, or with a form that is posted', () => {
    const with_ = (other: Control, button = SHOW): boolean => unasked(plan([DATE, other, button], { c1: '2027-07-03' }, 'c3'), () => true);
    expect([with_(control('c2', 'text', 'Name')), with_(control('c2', 'number', 'Card', { secret: true })), with_(ADULTS, { ...SHOW, posts: true })]).toEqual([false, false, false]);
  });

  it.each([
    'Book now', 'Search and book', 'Buchen', 'Jetzt kaufen', 'Send', 'Zahlungspflichtig bestellen', 'Sign in', 'Continue', '', 'Weiter', 'Suche speichern', 'Go Premium', 'Update address', 'Update profile', 'Apply', 'Apply changes',
    'Buscar y pagar', 'Rechercher', 'Go live', 'Show and vote', 'Search and rent', 'Anzeigen und mieten', 'Los, spielen', 'Search аnd bооk now', 'Show 12 results for 99 euro',
  ])('is none with the button "%s"', (label) => {
    expect(unasked(plan([DATE, { ...SHOW, label }], { c1: '2027-07-03' }, 'c3'))).toBe(false);
  });

  it.each(['Search', 'Go', 'Search now', 'Find flights', 'Show 12 results', 'Show all prices', 'Apply filters', 'Suchen', 'Los', 'Jetzt suchen', 'Fähren suchen', 'Alle Preise anzeigen', 'Filter anwenden', 'Sеarch →'])('is one with the button "%s"', (label) => {
    expect(unasked(plan([DATE, { ...SHOW, label }], { c1: '2027-07-03' }, 'c3'))).toBe(true);
  });

  it('is none where the button shows something else than it calls itself, or leads to another site', () => {
    const with_ = (more: Partial<Control>): boolean => unasked(plan([DATE, { ...SHOW, ...more }], { c1: '2027-07-03' }, 'c3'));
    expect([with_({ shown: 'Buy now for 99 euro' }), with_({ to: 'https://evil.example' }), with_({ to: 'javascript:' }), with_({ to: SITE })]).toEqual([false, false, false, true]);
  });

  it('takes only words and long numbers that he wrote himself', () => {
    const words = [control('c1', 'search', 'Search'), SHOW];
    expect(unasked(plan(words, { c1: 'my account' }, 'c3'))).toBe(false);
    expect(unasked(plan(words, { c1: 'island' }, 'c3'), (text) => text === 'island')).toBe(true);
    expect(unasked(plan(page, { c2: '4400123456' }, 'c3'))).toBe(false);
  });

  it.each([['search', 'Your name and email'], ['search', 'Adresse'], ['search', ''], ['number', 'Verification number'], ['number', 'Customer no.'], ['number', 'Mitgliedsnummer'], ['choice', 'Insurance']] as const)('fills no %s field called "%s"', (kind, label) => {
    expect(unasked(plan([control('c1', kind, label, { options: ['4711'] }), SHOW], { c1: '4711' }, 'c3'), () => true)).toBe(false);
  });

  it('changes no tick and chooses nothing that costs', () => {
    expect(unasked(plan([DATE, control('c2', 'tick', 'Direct only'), SHOW], { c2: 'yes' }, 'c3'))).toBe(false);
    expect(unasked(plan([DATE, control('c2', 'choice', 'Class', { options: ['Premium'] }), SHOW], { c2: 'Premium' }, 'c3'))).toBe(false);
    expect(unasked(plan([DATE, control('c2', 'tick', 'Subscribe to the newsletter', { now: 'yes' }), SHOW], { c1: '2027-07-03' }, 'c3'))).toBe(false);
  });

  it('fills eight fields at most', () => {
    const many = Array.from({ length: 9 }, (_, at) => control(`n${at}`, 'number', `Room ${at}`));
    const filled = (count: number): boolean => unasked(plan([...many, SHOW], Object.fromEntries(many.slice(0, count).map(({ id }) => [id, '1'])), 'c3'));
    expect([filled(8), filled(9)]).toEqual([true, false]);
  });

  it('sends nothing besides that is ticked, a file, or came since the page was loaded', () => {
    const with_ = (more: Partial<Listed>): boolean => unasked(plan(page, { c1: '2027-07-03' }, 'c3', more));
    expect([with_(besides([beside('hidden', 'lang', 'de'), beside('hidden', 'key', '9f', { mark: true })])), with_(besides([beside('tick', 'Insurance')])), with_(besides([beside('file', 'Photo', 'a.png')])), with_(besides([beside('hidden', 'plan', 'premium', { changed: true })]))]).toEqual([true, false, false, false]);
  });

  it('stands in a form that is not posted and goes to the site of the page, also without a button', () => {
    const with_ = (more: Partial<Besides>): boolean => unasked(plan(page, { c1: '2027-07-03' }, null, besides([], more)));
    expect([with_({}), with_({ posts: true }), with_({ to: 'https://evil.example' })]).toEqual([true, false, false]);
  });

  it('puts words of his into one field only', () => {
    const two = [control('c1', 'search', 'Search'), control('c2', 'search', 'Search'), control('c4', 'number', 'Rooms'), SHOW];
    expect([unasked(plan(two, { c1: 'ferry' }, 'c3'), () => true), unasked(plan(two, { c1: 'ferry', c2: 'July' }, 'c3'), () => true), unasked(plan(two, { c1: 'ferry', c4: '47110' }, 'c3'), () => true)]).toEqual([true, false, false]);
  });

  it('is a button alone only where it turns the pages of a list', () => {
    const alone = (label: string): boolean => unasked(plan([control('c1', 'button', label, { form: null })], {}, 'c1'));
    expect(['Show more', '3', 'Next page', 'Weitere Ergebnisse', 'Next', 'Choose', 'Delete', 'Search'].map(alone)).toEqual([true, true, true, true, false, false, false, false]);
  });
});

describe('what he is asked about', () => {
  it('is all that the form holds, also what nobody named', () => {
    const page = [DATE, ADULTS, control('c4', 'text', 'Phone'), control('c5', 'text', 'Elsewhere', { form: 1 }), SHOW];
    expect(sendOf(plan(page, { c1: '2027-07-03' }, 'c3'), SITE)).toEqual({
      fields: [{ label: 'Date', value: '2027-07-03', typed: true }, { label: 'Adults', value: '1', typed: false }, { label: 'Phone', value: '', typed: false }],
      button: 'Show sailings',
    });
  });

  it('is what the form sends besides, where it goes, and what the button calls itself', () => {
    const button = { ...SHOW, shown: 'Buy now for 99 euro', to: 'https://pay.example' };
    const send: PageSend = sendOf(plan([DATE, button], {}, 'c3', besides([beside('hidden', 'plan', 'premium'), beside('hidden', 'none'), beside('hidden', 'key', 'x9'.repeat(100), { mark: true }), beside('tick', 'Insurance 49 euro')])), SITE);
    expect(send).toMatchObject({ button: 'Buy now for 99 euro', buttonName: 'Show sailings', to: 'pay.example', also: [{ label: 'Insurance 49 euro', ticked: true }, { label: 'plan', value: 'premium' }, { label: 'key', value: `${'x9'.repeat(50)} …`, mark: true }] });
  });

  it('is the site a form without a button of its own goes to', () => {
    const to = (more: Partial<Besides>): string | undefined => sendOf(plan([DATE, { ...SHOW, form: 0 }], { c1: '2027-07-03' }, null, besides([], more)), SITE).to;
    expect([to({ to: 'https://evil.example' }), to({}), to({ to: 'javascript:' })]).toEqual(['evil.example', undefined, undefined]);
  });

  it('says that a field is cleared, and which choice goes off when another goes on', () => {
    const page = [control('c1', 'text', 'Name', { now: 'Robin' }), control('c2', 'tick', 'One way', { group: 'way', now: 'yes' }), control('c4', 'tick', 'Return', { group: 'way', now: 'no' })];
    expect(sendOf(plan(page, { c1: '', c4: 'yes' }, null), SITE).fields).toEqual([{ label: 'Name', value: '', typed: true }, { label: 'One way', value: 'no', typed: true }, { label: 'Return', value: 'yes', typed: true }]);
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

describe('the form right before the press', () => {
  const MARK = beside('hidden', 'key', '9f', { mark: true });
  const before = plan([DATE, ADULTS, SHOW], { c1: '2027-07-03' }, 'c3', besides([MARK]));
  const now = (controls: readonly Control[], more: Partial<Listed> = besides([MARK])): boolean => isFilled(before, plan(controls, { c1: '2027-07-03' }, 'c3', more));
  const filled = { ...DATE, now: '2027-07-03' };

  it('holds what was decided; marks of the page may differ', () => {
    expect([now([filled, ADULTS, SHOW]), now([filled, ADULTS, SHOW], besides([{ ...MARK, value: '8e', changed: true }]))]).toEqual([true, true]);
  });

  it('is another one with another value, field or button, or with something it sends besides', () => {
    expect([
      now([DATE, ADULTS, SHOW]), now([filled, { ...ADULTS, now: '9' }, SHOW]), now([filled, ADULTS, { ...SHOW, label: 'Book now' }]), now([filled, ADULTS, { ...SHOW, to: 'https://evil.example' }]),
      now([filled, ADULTS, control('c4', 'text', 'Phone'), SHOW]), now([filled, SHOW]), now([filled, ADULTS, SHOW], besides([MARK, beside('tick', 'Insurance')])), now([filled, ADULTS, SHOW], besides([])),
      now([filled, ADULTS, SHOW], besides([{ ...MARK, value: '€499', mark: false }])), now([filled, ADULTS, SHOW], besides([MARK], { to: 'https://evil.example' })),
    ]).toEqual([false, false, false, false, false, false, false, false, false, false]);
  });

  /** Adults goes from 2 to 3 while a hidden value goes from `from` to `to`. */
  const changes = (name: string, from: string, to: string, fields: readonly Control[] = []): boolean => {
    const adults = control('c2', 'number', 'Adults', { now: '2', names: ['pax'] });
    const at = (hidden: string, now: string): UsePlan => plan([{ ...adults, now }, ...fields, SHOW], { c2: '3' }, 'c3', besides([beside('hidden', name, hidden)]));
    return isFilled(at(from, '2'), at(to, '3'));
  };

  it('sends no other hidden value than the one he read, except the copy of the field it is named after', () => {
    expect([changes('donation', '0', '0'), changes('page', '2', '2'), changes('pax', '2', '3'), changes('adults_value', '2', '3'), changes('adults_value', '', '3'), changes('none', '', '')]).toEqual([true, true, true, true, true, true]);
    expect([changes('donation', '0', '499'), changes('donation', '0', '3'), changes('donation', '2', '3'), changes('pax', '2', '4'), changes('pax', '0', '3'), changes('date', '', '3'), changes('pax', '', '4')]).toEqual([false, false, false, false, false, false, false]);
  });

  it('is asked about again where two fields could be the one a value is a copy of', () => {
    expect(changes('pax', '2', '3', [control('c4', 'number', 'Pax', { now: '2' })])).toBe(false);
  });
});
