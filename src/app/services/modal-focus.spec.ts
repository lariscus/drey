import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { modalOpen, onModalOpen } from '@cards/modal-focus';
import { ModalFocusDirective } from './modal-focus.directive';

@Component({
  imports: [ModalFocusDirective],
  template: `
    <button id="opener">Open</button>
    @if (first()) {
      <div id="first" role="dialog" appModalFocus>
        <button id="a">A</button>
        <input id="x" type="radio" name="r" checked /><input id="y" type="radio" name="r" />
        <button disabled>off</button>
      </div>
    }
    @if (second()) {
      <div id="second" role="dialog" appModalFocus><button id="c">C</button></div>
    }
  `,
})
class Host {
  readonly first = signal(false);
  readonly second = signal(false);
}

describe('appModalFocus', () => {
  const el = (id: string): HTMLElement => document.getElementById(id)!;
  const active = (): string => document.activeElement?.id ?? '';

  async function rig() {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    const show = async (which: 'first' | 'second', on: boolean): Promise<void> => {
      fixture.componentInstance[which].set(on);
      fixture.detectChanges();
      await Promise.resolve();
    };
    fixture.detectChanges();
    el('opener').focus();
    return { show };
  }

  /** True when the trap moved focus itself; false when the browser's own step is left to do it. */
  function tab(shiftKey = false): boolean {
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event.defaultPrevented;
  }

  it('tells that the first dialog opened and the last one closed, not what is between', async () => {
    const { show } = await rig();
    const told: boolean[] = [];
    const off = onModalOpen(() => told.push(modalOpen()));
    await show('first', true);
    await show('second', true);
    await show('first', false);
    expect(told).toEqual([true]);
    await show('second', false);
    off();
    await show('first', true);
    expect(told).toEqual([true, false]);
  });

  it('takes the keyboard when the dialog opens and gives it back when it closes', async () => {
    const { show } = await rig();
    await show('first', true);
    expect(active()).toBe('first');
    await show('first', false);
    expect(active()).toBe('opener');
    expect(tab()).toBe(false);
  });

  it('goes round: from the last control to the first, and back', async () => {
    const { show } = await rig();
    await show('first', true);
    expect(tab()).toBe(true);
    expect(active()).toBe('a');
    expect(tab()).toBe(false);
    expect(tab(true)).toBe(true);
    expect(active()).toBe('x'); // the chosen radio button, not the disabled button behind it
    expect(tab()).toBe(true);
    expect(active()).toBe('a');
  });

  it('brings a Tab pressed outside back in, before the editor behind sees it', async () => {
    const { show } = await rig();
    await show('first', true);
    el('opener').focus();
    let seen = false;
    el('opener').addEventListener('keydown', () => (seen = true));
    tab();
    expect(active()).toBe('a');
    expect(seen).toBe(false);
  });

  it('a control of the dialog that uses Tab itself keeps it', async () => {
    const { show } = await rig();
    await show('second', true);
    el('c').focus();
    el('c').addEventListener('keydown', (event) => event.preventDefault());
    el('c').blur();
    el('c').focus();
    tab();
    expect(active()).toBe('c');
  });

  it('the dialog opened last holds the keyboard; focus goes back step by step, or past a closed one', async () => {
    const { show } = await rig();
    await show('first', true);
    el('a').focus();
    await show('second', true);
    tab();
    expect(active()).toBe('c');
    await show('second', false);
    expect(active()).toBe('a');

    await show('second', true);
    await show('first', false);
    await show('second', false);
    expect(active()).toBe('opener');
  });

  it('leaves the focus where the answer of the dialog put it', async () => {
    const { show } = await rig();
    const target = document.body.appendChild(document.createElement('button'));
    await show('first', true);
    target.focus();
    await show('first', false);
    expect(document.activeElement).toBe(target);
    target.remove();
  });
});
