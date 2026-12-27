// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { Control, Filling, Listed } from '../shared/controls.js';

/** This DOM has no layout: what carries `data-none`, or stands in it, is not shown. */
Element.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 100, 20);
(Element.prototype as { checkVisibility: unknown }).checkVisibility = function (this: Element) {
  return this.closest('[data-none]') === null;
};
(globalThis as { CSS?: unknown }).CSS ??= { escape: (text: string) => text };

let page: { list(next: number, linksAs?: 'opened' | 'pressed'): Listed; fill(id: string, value: string): Filling; holds(id: string, value: string): boolean };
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
      'Expiry date', 'Gültig bis', 'BIC', 'Pаssword', 'Passw\u00adord', 'Mot de passe', 'Social security number', 'Sort code', 'Name on card',
      'API key', 'Client secret', 'Recovery code', 'Access token', 'Token', 'Backup codes', 'Wiederherstellungsschlüssel', 'Security question answer', 'Zahlungsmittel', 'Payment method', 'Private key', 'Geheimer Schlüssel', 'Zugangsdaten', 'Seed phrase', 'Sicherheitsfrage', 'License key', 'Clave'].map((label) => `<label>${label} <input></label>`),
  ])('tells that %s is his alone, and never what stands in it', (html) => {
    const [field] = listOf(html.replace('<input', '<input value="4711"'));
    expect([field?.secret, field?.now]).toEqual([true, '***']);
  });

  it.each(['Keywords', 'Item', 'Postcode', 'Note to the crew', 'Booking reference', 'Zahl der Personen'])('are not his alone for a plain word: %s', (label) => {
    expect(listOf(`<label>${label} <input value="x"></label>`)[0]?.secret).toBe(false);
  });

  it('say what the Assistant wrote as long as it stands there, and nothing the page put in its place', () => {
    const [name, date] = listOf('<input aria-label="Name" value="Robin"><input type="date" value="2027-07-03">', 300);
    const written = (): unknown[] => page.list(310).controls.map(({ touched }) => touched);
    const input = document.querySelector('input')!;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    page.fill(name!.id, 'Kim');
    expect([written(), page.holds(name!.id, 'Kim'), written()]).toEqual([[undefined, undefined], false, [undefined, undefined]]);
    input.value = 'Kim';
    page.fill(date!.id, '2027-07-04');
    expect([page.holds(name!.id, 'Kim'), written()]).toEqual([true, [true, true]]);
    input.value = 'Robin';
    expect(written()).toEqual([undefined, true]);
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

  it('is told with its name, whatever stands in the fields to see', () => {
    const of = besidesOf(`<form method="post" action="https://pay.example/x"><input name="a" type="number" value="2" aria-label="Adults"><input type="hidden" name="donation" value="2"><input type="hidden" name="none">
      <span data-none><input type="checkbox" name="i" checked aria-label="Insurance 49 euro"><input type="checkbox" name="n" aria-label="News"><select name="s" aria-label="Plan"><option>Premium</select></span><button>Send</button></form>`);
    expect(of?.items.map(({ kind, label, value }) => [kind, label, value])).toEqual([['hidden', 'donation', '2'], ['hidden', 'none', ''], ['tick', 'Insurance 49 euro', ''], ['field', 'Plan', 'Premium']]);
    expect([of?.to, of?.posts]).toEqual(['https://pay.example', true]);
  });

  it.each(['€499', '499EUR', '1.499,00', '-499', 'RobinKeller', "O'Brien", 'acceptAll', 'premium2027', '4711471147114711', 'DonationOf499EuroForRobinKeller', 'pin 4711', 'fee-499eur-a1b2c3', 'Robin-Keller-1a2b3c', 'donation-499-euro-every-month-a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6', `${'a1b2c3d4'.repeat(16)}-499-euro`])('reads "%s" like anything else', (value) => {
    expect(besidesOf(`<form><input type="hidden" name="pin" value="${value}"></form>`)?.items[0]).toMatchObject({ value, mark: false });
  });

  it.each(['9f8a7b6c5d4e3f2a1b', '3f2504e0-4f89-41d3-9a0c-0305e82c3301', 'x7Kp2Qm9Zt4Lw8Rb3Nc6'])('takes "%s" for a mark of the page', (value) => {
    expect(besidesOf(`<form><input type="hidden" name="key" value="${value}"></form>`)?.items[0]?.mark).toBe(true);
  });

  it('is told apart once it changed since the page was loaded, and where one name stands twice', () => {
    const of = besidesOf('<form><input type="hidden" name="a" value="1"><input type="hidden" name="a" value="2"></form>', () => document.querySelector<HTMLInputElement>('[value="2"]')!.value = '3');
    expect(of?.items.map(({ id, value, changed }) => [id, value, changed])).toEqual([['a 0', '1', false], ['a 1', '3', true]]);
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

it('buttons with one name are told apart by their line', () => {
  const list = listOf('<ul><li>Rain jackets <button>Delete</button></li><li>Bicycle lock <button>Delete</button></li></ul><button>Add</button>', 4300);
  expect(list.map(({ label, row }) => [label, row])).toEqual([['Delete', 'Rain jackets'], ['Delete', 'Bicycle lock'], ['Add', undefined]]);
});

describe('the links of a released tab', () => {
  const html = '<a href="/change?b=1">Change booking</a><a href="https://evil.example/">Elsewhere</a><a href="//me:x@localhost/">Named</a><a href="javascript:pay()">Pay</a><a href="#more">More</a><a href="/hidden" data-none>Hidden</a><button>Go</button>';
  const listed = (next: number, linksAs?: 'opened' | 'pressed') => {
    document.body.innerHTML = html;
    const { controls, links } = page.list(next, linksAs);
    return { controls: controls.map(({ label }) => label), links: links?.map(({ label, address }) => [label, address]) };
  };

  it('come with their address where they are opened by it, and what a script gives a meaning is a button', () => {
    expect(listed(4000, 'opened')).toEqual({ controls: ['Pay', 'More', 'Go'], links: [['Change booking', `${location.origin}/change?b=1`]] });
  });

  it('are all there for an address that is listed, however many the page has', () => {
    document.body.innerHTML = `<a href="/e?m=3">Details</a>${Array.from({ length: 250 }, (_none, at) => `<a href="/p${at}">Page</a>`).join('')}<a href="/e?m=3">Delete</a>`;
    const links = page.list(5000, 'opened').links!;
    expect([links.length, links.at(-1)!.label]).toEqual([201, 'Delete']);
  });

  it('are buttons where they are pressed, and are not told elsewhere', () => {
    expect(listed(4100, 'pressed').controls).toEqual(['Change booking', 'Pay', 'More', 'Go']);
    expect(listed(4200).controls).toEqual(['Pay', 'More', 'Go']);
  });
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
