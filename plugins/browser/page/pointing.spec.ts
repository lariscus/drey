// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { describe as describeElement } from './parts/describe.js';
import { sourceOf } from './parts/source.js';
import { sourceInAttributes } from './parts/source-attributes.js';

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
