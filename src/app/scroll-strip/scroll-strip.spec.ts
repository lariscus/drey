import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScrollStrip } from './scroll-strip';

describe('ScrollStrip', () => {
  let fixture: ComponentFixture<ScrollStrip>;
  let host: HTMLElement;
  let scroller: HTMLElement;

  /** jsdom has no layout: the geometry the strip reads is set by hand. */
  function geometry(hostWidth: number, content: number, scrollLeft: number): void {
    const define = (el: HTMLElement, name: string, value: number): void => {
      Object.defineProperty(el, name, { configurable: true, writable: true, value });
    };
    define(host, 'clientWidth', hostWidth);
    define(scroller, 'scrollWidth', Math.max(content, hostWidth));
    // Once the arrows show the row's own box is 48 px narrower.
    define(scroller, 'clientWidth', content > hostWidth ? hostWidth - 48 : hostWidth);
    define(scroller, 'scrollLeft', scrollLeft);
    scroller.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
  }

  const arrow = (side: 'left' | 'right'): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>(`.sa.${side}`);

  beforeEach(() => {
    fixture = TestBed.createComponent(ScrollStrip);
    fixture.componentRef.setInput('leftLabel', 'Scroll tabs left');
    fixture.componentRef.setInput('rightLabel', 'Scroll tabs right');
    fixture.detectChanges();
    host = fixture.nativeElement as HTMLElement;
    scroller = host.querySelector<HTMLElement>('.scroller')!;
  });

  it('shows neither arrow while everything fits', () => {
    geometry(600, 500, 0);
    expect(arrow('left')).toBeNull();
    expect(arrow('right')).toBeNull();
    expect(scroller.classList.contains('over')).toBe(false);
  });

  it('shows both arrows when the row overflows, the left one dead at the left end', () => {
    geometry(600, 900, 0);
    expect(arrow('left')?.disabled).toBe(true);
    expect(arrow('left')?.getAttribute('aria-disabled')).toBe('true');
    expect(arrow('right')?.disabled).toBe(false);
    expect(arrow('left')?.getAttribute('aria-label')).toBe('Scroll tabs left');
    expect(scroller.classList.contains('cut-left')).toBe(false);
    expect(scroller.classList.contains('cut-right')).toBe(true);
  });

  it('keeps both arrows in the middle, and the right one dead at the right end', () => {
    geometry(600, 900, 120);
    expect(arrow('left')?.disabled).toBe(false);
    expect(arrow('right')?.disabled).toBe(false);
    expect(scroller.classList.contains('cut-left') && scroller.classList.contains('cut-right')).toBe(true);
    geometry(600, 900, 348);
    expect(arrow('right')?.disabled).toBe(true);
    expect(arrow('left')?.disabled).toBe(false);
    expect(scroller.classList.contains('cut-right')).toBe(false);
  });

  it('a click scrolls by about two thirds of the visible row', () => {
    geometry(600, 900, 0);
    const by = vi.fn();
    scroller.scrollBy = by as unknown as typeof scroller.scrollBy;
    arrow('right')!.click();
    expect(by).toHaveBeenCalledWith(expect.objectContaining({ left: 552 * 0.66 }));
  });

  it('the wheel scrolls the row sideways only while it overflows', () => {
    geometry(600, 900, 0);
    const wheel = new WheelEvent('wheel', { deltaY: 40, cancelable: true });
    scroller.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(true);
    expect(scroller.scrollLeft).toBe(40);
    geometry(600, 500, 0);
    const idle = new WheelEvent('wheel', { deltaY: 40, cancelable: true });
    scroller.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);
  });
});
