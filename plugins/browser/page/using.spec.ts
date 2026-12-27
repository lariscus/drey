// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { Control, Filling } from '../shared/controls.js';

/** This DOM has no layout: what carries `data-none`, or stands in it, is not shown. */
Element.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 100, 20);
(Element.prototype as { checkVisibility: unknown }).checkVisibility = function (this: Element) {
  return this.closest('[data-none]') === null;
};
(globalThis as { CSS?: unknown }).CSS ??= { escape: (text: string) => text };

let page: { list(next: number): readonly Control[]; fill(id: string, value: string): Filling };
beforeAll(async () => {
  await import('./using.js');
  page = (globalThis as unknown as { dreyUsing: typeof page }).dreyUsing;
});
const listOf = (html: string, next = 1): readonly Control[] => {
  document.body.innerHTML = html;
  return page.list(next);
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
  ])('tells that %s is his alone, and never what stands in it', (html) => {
    const [field] = listOf(html.replace('<input', '<input value="4711"'));
    expect([field?.secret, field?.now]).toEqual([true, '***']);
  });

  it('keep their names, and no name ever comes to mean another one', () => {
    const [first] = listOf('<button>One</button>', 500);
    expect(first?.id).toBe('c500');
    document.body.insertAdjacentHTML('afterbegin', '<button>New</button>');
    expect(page.list(501).map(({ id, label }) => [id, label])).toEqual([['c501', 'New'], ['c500', 'One']]);
    document.body.innerHTML = '<button>One</button>';
    expect(page.list(502).map(({ id }) => id)).toEqual(['c502']);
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

describe('filling in', () => {
  it('sets a choice and a date with the events a page listens to, and refuses what does not fit', () => {
    const [choice, date] = listOf('<select><option value="p">Pier</option><option value="h">Harbour</option></select><input type="date">', 800);
    const heard: string[] = [];
    document.body.addEventListener('change', ({ target }) => heard.push((target as HTMLInputElement).value));
    expect([page.fill(choice!.id, 'harbour'), page.fill(date!.id, '2027-07-03'), page.fill(choice!.id, 'Mars'), page.fill(date!.id, 'tomorrow')]).toEqual(['done', 'done', 'no-option', 'bad-value']);
    expect(heard.slice(0, 2)).toEqual(['h', '2027-07-03']);
  });
});
