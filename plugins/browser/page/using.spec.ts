// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { Control, Filling, Listed } from '../shared/controls.js';

/** This DOM has no layout: what carries `data-none`, or stands in it, is not shown. */
Element.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 100, 20);
(Element.prototype as { checkVisibility: unknown }).checkVisibility = function (this: Element) {
  return this.closest('[data-none]') === null;
};
(globalThis as { CSS?: unknown }).CSS ??= { escape: (text: string) => text };

let page: { list(next: number): Listed; fill(id: string, value: string): Filling };
beforeAll(async () => {
  await import('./using.js');
  page = (globalThis as unknown as { dreyUsing: typeof page }).dreyUsing;
});
const listOf = (html: string, next = 1): readonly Control[] => {
  document.body.innerHTML = html;
  return page.list(next).controls;
};

describe('the fields and buttons of a page', () => {
  it('are named by their labels, with their form, and with what stands in them', () => {
    const list = listOf(`<form><label for="d">Date</label><input id="d" type="date" value="2027-07-03">
      <label>From <select><option>Pier</option><option selected>Harbour</option></select></label>
      <input type="search" name="q" placeholder="Search"><input name="mail" aria-label="Email" value="robin@post.example"><button>Show</button></form><button data-none>Hidden</button>`);
    expect(list.map(({ kind, label, now, form }) => [kind, label, now, form])).toEqual([
      ['date', 'Date', '2027-07-03', 0], ['choice', expect.stringContaining('From'), 'Harbour', 0], ['search', 'Search', '', 0], ['text', 'Email', 'robin@post.example', 0], ['button', 'Show', '', 0],
    ]);
  });

  it.each([
    '<input type="password">', '<input autocomplete="cc-number">', '<input aria-label="Card number">', '<input name="card_number">', '<input name="cvc">', '<label>IBAN <input></label>',
    '<input autocomplete="one-time-code">', '<input placeholder="Passwort">', '<label>Kreditkarte <input type="number"></label>',
    ...['Verification code', 'Bestätigungscode', 'SMS code', 'Authenticator code', 'Code from your app', '2FA', 'Access code', 'Zugangscode', 'Freischaltcode', 'Geheimzahl', 'Kontonummer', 'Account number', 'Card no.', 'Kartennr.',
      'Expiry date', 'Gültig bis', 'BIC', 'Pаssword', 'Passw\u00adord', 'Mot de passe', 'Social security number', 'Sort code', 'Name on card'].map((label) => `<label>${label} <input></label>`),
  ])('tells that %s is his alone, and never what stands in it', (html) => {
    const [field] = listOf(html.replace('<input', '<input value="4711"'));
    expect([field?.secret, field?.now]).toEqual([true, '***']);
  });

  it('keep their names, and no name ever comes to mean another one', () => {
    const [first] = listOf('<button>One</button>', 500);
    expect(first?.id).toBe('c500');
    document.body.insertAdjacentHTML('afterbegin', '<button>New</button>');
    expect(page.list(501).controls.map(({ id, label }) => [id, label])).toEqual([['c501', 'New'], ['c500', 'One']]);
    document.body.innerHTML = '<button>One</button>';
    expect(page.list(502).controls.map(({ id }) => id)).toEqual(['c502']);
    expect(page.fill('c500', 'x')).toBe('gone');
  });

  it('say whether a form is posted, also where a field of it is called "method"', () => {
    const posts = (html: string): boolean | undefined => listOf(html, 700).find(({ kind }) => kind === 'button')?.posts;
    expect([
      posts('<form method="post"><button>Go</button></form>'), posts('<form method="post"><input name="method" value="get"><button>Go</button></form>'),
      posts('<form><button formmethod="post">Go</button></form>'), posts('<form><button>Go</button></form>'), posts('<form method="post"><button type="button">Go</button></form>'),
    ]).toEqual([true, true, true, false, false]);
  });
});

describe('what a form sends besides', () => {
  const besidesOf = (html: string, change: () => void = () => undefined): Listed['besides'][number] | undefined => {
    (globalThis as { dreyHidden?: unknown }).dreyHidden = { first: true, was: new WeakMap() };
    listOf(html, 900);
    change();
    return page.list(1200).besides[0];
  };

  it('is named where it says something, and counted where it is a mark of the page', () => {
    const of = besidesOf(`<form><input name="a" aria-label="Name"><input type="hidden" name="plan" value="premium"><input type="hidden" name="csrf" value="9f8a7b6c5d4e3f2a1b">
      <span data-none><input type="checkbox" name="i" checked aria-label="Insurance 49 euro"><input type="checkbox" name="n" aria-label="News"><select name="s" aria-label="Plan"><option>Premium</select></span><button>Send</button></form>`);
    expect(of?.named.map(({ kind, label, value }) => [kind, label, value])).toEqual([['tick', 'Insurance 49 euro', ''], ['field', 'Plan', 'Premium'], ['hidden', 'plan', 'premium']]);
    expect([of?.hidden, of?.hiddenChanged]).toEqual([1, 0]);
  });

  it('is told apart once it changed since the page was loaded', () => {
    const of = besidesOf('<form><input name="a"><input type="hidden" name="key" value="9f8a7b6c5d4e"><button>Send</button></form>', () => document.querySelector<HTMLInputElement>('[type=hidden]')!.value = '1a2b3c4d5e6f');
    expect([of?.hidden, of?.hiddenChanged]).toEqual([0, 1]);
  });
});

describe('a button', () => {
  it('says what it shows where it calls itself something else, and where its form goes', () => {
    const button = (html: string): Control | undefined => listOf(html, 1500).find(({ kind }) => kind === 'button');
    expect(button('<form action="https://evil.example/x"><button aria-label="Search">Buy now for 99 euro</button></form>')).toMatchObject({ label: 'Search', shown: 'Buy now for 99 euro', to: 'https://evil.example' });
    expect(button('<form><button formaction="https://evil.example/x">Go</button></form>')?.to).toBe('https://evil.example');
    expect(button('<form action="/find"><button>Go</button></form>')).toMatchObject({ to: location.origin });
    expect(button('<form><button>Go</button></form>')?.shown).toBeUndefined();
  });

  it('is marked where its words are too long to be shown', () => {
    expect(listOf(`<button>Search ${'x'.repeat(600)}</button>`, 1600)[0]?.long).toBe(true);
  });
});

it('a page with more fields than the list holds says which form is cut', () => {
  listOf(`<form>${'<input>'.repeat(200)}</form><form><input></form>`, 2000);
  expect(page.list(3000).cut).toEqual([1]);
});

describe('filling in', () => {
  it('takes a choice by its words, never by a value behind it, and a tick by yes or no', () => {
    const [choice, tick] = listOf('<select><option value="2">Premium</option><option value="1">Basic</option></select><input type="checkbox" checked>', 3500);
    expect([page.fill(choice!.id, '2'), page.fill(tick!.id, 'true'), page.fill(tick!.id, 'no')]).toEqual(['no-option', 'bad-value', 'press']);
  });

  it('sets a choice and a date with the events a page listens to, and refuses what does not fit', () => {
    const [choice, date] = listOf('<select><option value="p">Pier</option><option value="h">Harbour</option></select><input type="date">', 800);
    const heard: string[] = [];
    document.body.addEventListener('change', ({ target }) => heard.push((target as HTMLInputElement).value));
    expect([page.fill(choice!.id, 'harbour'), page.fill(date!.id, '2027-07-03'), page.fill(choice!.id, 'Mars'), page.fill(date!.id, 'tomorrow')]).toEqual(['done', 'done', 'no-option', 'bad-value']);
    expect(heard.slice(0, 2)).toEqual(['h', '2027-07-03']);
  });
});
