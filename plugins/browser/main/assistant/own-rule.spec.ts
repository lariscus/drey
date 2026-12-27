import { describe, expect, it } from 'vitest';
import type { Beside, Control, Listed } from '../../shared/controls.js';
import { planOf, type UsePlan } from './form-rule.js';
import { pageAsked } from './own-open.js';
import { goesUnasked, opensUnasked, type PageAsked } from './own-rule.js';

const SITE = 'http://localhost:4300';
const field: Control = { id: 'c1', kind: 'text', label: 'Item', now: '', form: 0, off: false, secret: false, posts: false };
const button = { ...field, id: 'c2', kind: 'button' as const, label: 'Delete', posts: true, to: SITE };
const plan = (fill: string | null, more: { button?: object; items?: readonly Beside[] } = {}): UsePlan =>
  planOf({ fill: fill === null ? [] : [{ control: 'c1', value: fill }], press: 'c2' }, { controls: [field, { ...button, ...more.button }], besides: [{ form: 0, to: SITE, posts: true, items: more.items ?? [] }], cut: [] }) as UsePlan;

describe('what is typed and pressed in a released tab', () => {
  it('is always asked on a foreign site', () => {
    const at = { site: SITE, app: false, mixed: false };
    expect([goesUnasked(plan('Binoculars'), at), goesUnasked(plan(null), at)]).toEqual([false, false]);
  });

  it('goes unasked in an app of his own, also where it sends and deletes', () => {
    const at = { site: SITE, app: true, mixed: false };
    expect([goesUnasked(plan('Binoculars'), at), goesUnasked(plan(null), at)]).toEqual([true, true]);
  });

  it('is asked there too where the form goes elsewhere, holds a file, or could carry something of another tab', () => {
    const at = { site: SITE, app: true, mixed: false };
    const file: Beside = { id: 'f 0', kind: 'file', label: 'Photo', value: 'a.png', changed: false, mark: false };
    expect([goesUnasked(plan('x', { button: { to: 'http://localhost:4301' } }), at), goesUnasked(plan('x', { items: [file] }), at)]).toEqual([false, false]);
    expect([goesUnasked(plan('x'), { ...at, mixed: true }), goesUnasked(plan(null), { ...at, mixed: true })]).toEqual([false, false]);
  });

  it('never is a password', () => {
    expect(planOf({ fill: [{ control: 'c1', value: 'x' }], press: null }, { controls: [{ ...field, secret: true }], besides: [], cut: [] })).toMatchObject({ fault: 'secret' });
  });
});

describe('a page of the site', () => {
  const at = { site: 'https://ferries.example', app: false, mixed: false };
  const open = (path: string, label: string | readonly string[] = 'Next', more = {}): boolean => opensUnasked({ address: `https://ferries.example${path}`, labels: [label].flat() }, { ...at, ...more });

  it('opens unasked by a link that only leads there', () => {
    expect([open('/my-trip/change'), open('/trips?page=2'), open('/my-trip', 'Change booking')]).toEqual([true, true, true]);
  });

  it.each([['/x', 'Delete account'], ['/x', 'Buchung stornieren'], ['/x', 'Abmelden'], ['/booking/5/cancel', 'Next'], ['/x?do=deleteItem', 'Next'], ['/log-out', 'Bye'], ['/l%C3%B6schen', 'Next'], ['/%64elete', 'Next'], ['/x', 'Jetzt bezahlen'], ['/unsubscribe', 'Next'], ['/sign_out', 'Next']])('is asked about where the link names an action: %s "%s"', (path, label) => {
    expect(open(path, label)).toBe(false);
  });

  it('is asked about where the model made up the address, or the chat read a tab of another site', () => {
    expect([open('/trips?d=4812', []), open('/my-trip', 'Next', { mixed: true })]).toEqual([false, false]);
    expect([open('/any', [], { app: true }), open('/any', [], { app: true, mixed: true })]).toEqual([true, false]);
  });
});

describe('several links to one address', () => {
  const address = 'https://ferries.example/e?id=5&m=3';
  const listed = (...labels: string[]): Listed => ({ controls: [], besides: [], cut: [], links: labels.map((label, at) => ({ id: `c${at + 1}`, label, address: at === 0 ? address : `${address}#more` })) });
  const opens = (list: Listed, open: string): boolean => opensUnasked(pageAsked({ fill: [], press: null, open }, list, address) as PageAsked, { site: 'https://ferries.example', app: false, mixed: false });

  it('are all looked at, also where the call names the harmless one or the address', () => {
    const list = listed('Details', 'Delete');
    expect([opens(list, 'c1'), opens(list, 'c2'), opens(list, '/e?id=5&m=3')]).toEqual([false, false, false]);
    expect(opens(listed('Details', 'More'), 'c1')).toBe(true);
  });

  it('one without words is asked about, and does not make its neighbour one', () => {
    expect([opens(listed('', 'Details'), 'c1'), opens(listed('', 'Details'), 'c2')]).toEqual([false, true]);
  });

  it('do not vouch for a word the model puts behind the address', () => {
    expect(opens(listed('Details'), '/e?id=5&m=3#4812')).toBe(false);
  });
});

describe('the page a call asks for', () => {
  const at = 'https://ferries.example/my-trip';
  const listed: Listed = { controls: [], besides: [], cut: [], links: [{ id: 'c5', label: 'Change', address: 'https://ferries.example/change?b=1' }] };
  const asked = (use: object) => pageAsked({ fill: [], press: null, open: null, ...use }, listed, at);

  it('is a link by its name, pressed or opened, or an address of the site', () => {
    expect([asked({ press: 'c5' }), asked({ open: 'c5' }), asked({ open: 'https://ferries.example/change?b=1' })].map((one) => one !== null && 'labels' in one && one.labels)).toEqual([['Change'], ['Change'], ['Change']]);
    expect(asked({ open: '/change?b=2' })).toEqual({ address: 'https://ferries.example/change?b=2', labels: [] });
    expect(asked({ press: 'c1' })).toBeNull();
  });

  it('is no other site, port or scheme, and nothing beside something typed', () => {
    const faults = ['https://evil.example/', 'https://ferries.example:8443/', 'http://ferries.example/', 'javascript:alert(1)', 'https://me:x@ferries.example/', '//evil.example/', 'file:///c:/x'].map((open) => asked({ open }));
    expect(new Set(faults.map((one) => JSON.stringify(one)))).toEqual(new Set(['{"fault":"elsewhere"}']));
    expect([asked({ open: 'c9' }), asked({ open: 'c5', press: 'c1' }), asked({ press: 'c5', fill: [{ control: 'c1', value: 'x' }] })]).toEqual([{ fault: 'no-control' }, { fault: 'one-thing' }, { fault: 'one-thing' }]);
  });
});
