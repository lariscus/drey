import { ComponentFixture, TestBed } from '@angular/core/testing';

import type { TextColour } from '@markdown-surface/text-colour';
import { TextColourPicker } from './text-colour-picker';

/**
 * req-440 (owner ruling and defect): the picker offers the theme palette and *no colour* only, and
 * keeps its keys — the arrows move between the swatches, Enter picks, Escape asks to close, and
 * none of them travels on to the editor (Enter replaced the selection with a line break).
 */
describe('TextColourPicker', () => {
  let fixture: ComponentFixture<TextColourPicker>;
  let picked: (TextColour | null)[];
  let dismissed: number;
  let reachedOutside: string[];
  const outside = (event: KeyboardEvent): void => {
    reachedOutside.push(event.key);
  };

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const swatches = (): HTMLButtonElement[] => [...host().querySelectorAll<HTMLButtonElement>('button.dot')];
  const press = (key: string): void => {
    (document.activeElement ?? host()).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [TextColourPicker] }).compileComponents();
    fixture = TestBed.createComponent(TextColourPicker);
    document.body.append(host());
    picked = [];
    dismissed = 0;
    reachedOutside = [];
    document.addEventListener('keydown', outside);
    fixture.componentInstance.pick.subscribe((colour) => picked.push(colour));
    fixture.componentInstance.dismiss.subscribe(() => (dismissed += 1));
    fixture.componentRef.setInput('autofocus', true);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    document.removeEventListener('keydown', outside);
    host().remove();
  });

  it('offers the seven theme colours and no colour — no free colour', () => {
    expect(swatches().map((b) => b.getAttribute('aria-label'))).toEqual(['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Muted', 'No color']);
    expect(host().querySelector('input')).toBeNull();
  });

  it('moves between the swatches with the arrows and picks with Enter; nothing reaches the editor', () => {
    // No color at the selection: the focus starts on No color, the current one; ArrowRight wraps to Red.
    expect(document.activeElement).toBe(swatches()[7]);
    press('ArrowRight');
    press('ArrowRight');
    press('ArrowRight');
    expect(document.activeElement).toBe(swatches()[2]);
    press('ArrowLeft');
    press('Enter');
    expect(picked).toEqual(['orange']);
    press('ArrowLeft');
    press('ArrowLeft'); // wraps to No color
    press('Enter');
    expect(picked).toEqual(['orange', null]);
    expect(reachedOutside).toEqual([]);
  });

  it('asks to close on Escape, which stays in the picker too', () => {
    press('Escape');
    expect(dismissed).toBe(1);
    expect(reachedOutside).toEqual([]);
  });
});
