// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { describe as describeElement } from './parts/describe.js';
import { sourceOf } from './parts/source.js';
import { sourceInAttributes } from './parts/source-attributes.js';

/** This DOM has no layout: every element has a place, those with `data-none` have no size. */
Element.prototype.getBoundingClientRect = function (this: Element) {
  return this.hasAttribute('data-none') ? new DOMRect(0, 0, 0, 0) : new DOMRect(10, 10, 100, 20);
};

const SECRETS = ['hunter2', 'my street', 'typed note', 'secret draft'];

describe('what is taken of an element', () => {
  it('is never what stands in a form field, also of a form that hides behind its fields\' names', () => {
    document.body.innerHTML = `
      <form id="login" aria-label="Sign in">
        <label for="pw">Password</label> <input id="pw" type="password" value="hunter2">
        <input name="tagName" value="my street"><input name="getAttribute"><input name="parentNode">
        <textarea>typed note</textarea><div contenteditable="true"><b>secret draft</b></div>
        <button>Go</button><script>hidden()</script>
      </form>`;
    const taken = ['form', 'body', '#pw', 'textarea', '[contenteditable]', '[contenteditable] b'].map((selector) => describeElement(document.querySelector(selector)!));
    for (const secret of SECRETS) {
      expect(JSON.stringify(taken)).not.toContain(secret);
    }
    expect(taken[0]).toMatchObject({ tag: 'form', role: 'form', name: 'Sign in', text: 'Password Go', selector: '[id="login"]' });
    expect(taken[2]).toMatchObject({ tag: 'input', role: 'textbox', name: 'Password', text: '' });
  });
});

describe('what is typed where no form field is', () => {
  it('is not taken either: roles, boxes over an unseen input', () => {
    document.body.innerHTML = `
      <section><p>Hello</p><div role="textbox"><span>secret draft</span></div>
      <div id="code"><i>4</i><i>7</i><i>1</i><input autocomplete="one-time-code"></div></section>`;
    expect(describeElement(document.querySelector('section')!)['text']).toBe('Hello');
    expect(describeElement(document.querySelector('span')!)['text']).toBe('');
    expect(describeElement(document.querySelector('#code i')!)['text']).toBe('');
  });
});

describe('a field that does not show what is typed into it', () => {
  const textOf = (html: string): unknown => {
    document.body.innerHTML = `<section><p>Hello</p>${html}</section>`;
    return describeElement(document.querySelector('section')!)['text'];
  };

  it.each([
    ['of no size', '<div><div data-none><textarea data-none></textarea></div><pre>secret draft</pre></div>'],
    ['without ink', '<div><textarea style="color: rgba(0, 0, 0, 0)"></textarea><pre>secret draft</pre></div>'],
    ['in a transparent wrapper', '<div><div style="opacity: 0"><input></div><b>4</b></div>'],
    ['off the page', '<div><input class="away"><b>4</b></div>'],
    ['cut off by what holds it', '<div><div data-none style="overflow-x: hidden; overflow-y: hidden"><textarea></textarea></div><pre>secret draft</pre></div>'],
    ['with a measuring copy beside it', '<div><i style="color: transparent">secret draft</i><textarea></textarea></div>'],
  ])('hides what is around it: %s', (_name, html) => {
    const place = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return this.className === 'away' ? new DOMRect(-9999, 10, 100, 20) : place.call(this);
    };
    expect(textOf(html)).toBe('Hello');
    Element.prototype.getBoundingClientRect = place;
  });

  it('takes nothing from an ordinary page: a search field, a closed menu with one', () => {
    expect(textOf('<label>Find <input type="search"></label><p>Card</p>')).toBe('Hello Find Card');
    expect(textOf('<nav style="opacity: 0"><a>Home</a><input data-none></nav><p>Card</p>')).toBe('Hello Card');
  });
});

describe('where an element comes from', () => {
  it('is read from what a development build leaves on the page, the nearest one', () => {
    document.body.innerHTML = '<main data-astro-source-file="src/Page.astro" data-astro-source-loc="7:3"><p><b></b></p></main>';
    const element = document.querySelector('b')!;
    Object.assign(element.parentElement!, { __svelte_meta: { loc: { file: 'src/P.svelte', line: 4, column: 0 } }, __reactFiber$x: { _debugOwner: { type: { name: 'Text' } } } });
    expect([...sourceInAttributes(element), ...sourceOf(element)]).toEqual([
      { from: 'attribute', file: 'src/Page.astro', line: 7, column: 3 },
      { from: 'svelte', file: 'src/P.svelte', line: 4 },
      { from: 'react', component: 'Text' },
    ]);
  });
});
