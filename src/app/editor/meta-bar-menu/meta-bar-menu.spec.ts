import { TestBed } from '@angular/core/testing';
import type { MetaBarMenu } from '../../../../shared/plugin-api/renderer';
import { MetaBarMenuButton, menuWordsPx } from './meta-bar-menu';

const menu = (one: () => void, two: () => void): MetaBarMenu => ({
  labelKey: 'editor.save',
  titleKey: 'editor.save',
  icon: 'play',
  groups: [[{ id: 'all', text: 'Start all', count: 2, run: one }], [{ id: 'a', text: 'trag die Abfahrten ein', run: two }, { id: 'b', text: 'such das', disabled: 'It runs already', run: two }]],
});

describe('a plugin menu in the head of a note', () => {
  const setup = (one = vi.fn(), two = vi.fn()) => {
    const fixture = TestBed.createComponent(MetaBarMenuButton);
    fixture.componentRef.setInput('menu', menu(one, two));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const open = (): void => {
      root.querySelector<HTMLButtonElement>('.head')!.click();
      fixture.detectChanges();
    };
    return { fixture, root, open, one, two };
  };

  it('opens under its button and says each entry in full', () => {
    const { root, open } = setup();
    expect(root.querySelector('[role="menu"]')).toBeNull();
    open();
    expect([...root.querySelectorAll('[role="menuitem"] .text')].map((row) => row.textContent)).toEqual(['Start all', 'trag die Abfahrten ein', 'such das']);
    expect(root.querySelector('.head')!.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelectorAll('[role="separator"]')).toHaveLength(1);
  });

  it('runs an entry once and closes; one that cannot run says why and does nothing', () => {
    const { fixture, root, open, two } = setup();
    open();
    const row = (id: string) => root.querySelector<HTMLButtonElement>(`[data-entry="${id}"]`)!;
    expect(row('b').title).toBe('It runs already');
    row('b').click();
    expect(two).not.toHaveBeenCalled();
    row('a').click();
    fixture.detectChanges();
    expect(two).toHaveBeenCalledTimes(1);
    expect(root.querySelector('[role="menu"]')).toBeNull();
  });

  it('keeps its number alone beside the bar of a changed note where the head is narrow, and its name for a reader', () => {
    const { fixture, root } = setup();
    fixture.componentRef.setInput('menu', { ...menu(vi.fn(), vi.fn()), params: { count: 2 } });
    fixture.componentRef.setInput('wordsFrom', menuWordsPx(true, false));
    fixture.detectChanges();
    const head = root.querySelector('.head')!;
    const words = head.getAttribute('aria-label');
    expect(head.textContent!.trim()).toBe(words);
    (fixture.componentInstance as unknown as { room: { set(px: number): void } }).room.set(640);
    fixture.detectChanges();
    expect([head.textContent!.trim(), head.getAttribute('aria-label')]).toEqual(['2', words]);
  });

  it('closes with Escape and with a click beside it', () => {
    const { fixture, root, open } = setup();
    open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(root.querySelector('[role="menu"]')).toBeNull();
    open();
    root.querySelector<HTMLElement>('.backdrop')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[role="menu"]')).toBeNull();
  });
});
