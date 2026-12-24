// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { handleSelectAllKey, selectAllInFocus } from './select-all-scope';

function key(target: Element, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, cancelable: true, bubbles: true, ...init });
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

describe('scoped select-all (D-207)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
  });

  function mount(): { scope: HTMLElement; chrome: HTMLElement; field: HTMLInputElement } {
    document.body.innerHTML =
      '<div id="chrome">348 words</div><div id="log" data-select-scope tabindex="-1"><p id="line">run log text</p></div><input id="f">';
    return {
      scope: document.getElementById('log') as HTMLElement,
      chrome: document.getElementById('chrome') as HTMLElement,
      field: document.getElementById('f') as HTMLInputElement,
    };
  }

  it('selects only the scope under the target and prevents the default', () => {
    mount();
    const event = key(document.getElementById('line') as HTMLElement);
    expect(handleSelectAllKey(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(window.getSelection()?.toString()).toBe('run log text');
  });

  it('does nothing, and keeps the default off, outside a scope', () => {
    const { chrome } = mount();
    const event = key(chrome);
    expect(handleSelectAllKey(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(window.getSelection()?.toString()).toBe('');
  });

  it('leaves a field and a contenteditable surface alone', () => {
    const { field } = mount();
    const field_ev = key(field);
    expect(handleSelectAllKey(field_ev)).toBe(false);
    expect(field_ev.defaultPrevented).toBe(false);
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    document.body.append(editable);
    expect(handleSelectAllKey(key(editable))).toBe(false);
  });

  it('ignores other chords', () => {
    const { chrome } = mount();
    expect(handleSelectAllKey(key(chrome, { key: 'b' }))).toBe(false);
    expect(handleSelectAllKey(key(chrome, { shiftKey: true }))).toBe(false);
    expect(handleSelectAllKey(key(chrome, { ctrlKey: false }))).toBe(false);
  });

  it('selectAllInFocus follows the focused element', () => {
    const { scope, field } = mount();
    scope.focus();
    expect(selectAllInFocus(document)).toBe(true);
    expect(window.getSelection()?.toString()).toBe('run log text');
    field.focus();
    expect(selectAllInFocus(document)).toBe(false);
  });
});
