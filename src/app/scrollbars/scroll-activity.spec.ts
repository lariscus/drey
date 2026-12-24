// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLLBAR_LINGER_MS, watchScrollActivity } from './scroll-activity';

describe('watchScrollActivity', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('marks a scroller while it scrolls and clears the mark afterwards', () => {
    watchScrollActivity(document);
    const box = document.createElement('div');
    document.body.append(box);
    box.dispatchEvent(new Event('scroll'));
    expect(box.hasAttribute('data-scrolling')).toBe(true);
    vi.advanceTimersByTime(SCROLLBAR_LINGER_MS);
    expect(box.hasAttribute('data-scrolling')).toBe(false);
  });

  describe('hover (req-431)', () => {
    const scroller = (): { outer: HTMLElement; inner: HTMLElement; plain: HTMLElement } => {
      const outer = document.createElement('div');
      outer.style.overflowY = 'auto';
      const inner = document.createElement('div');
      inner.style.overflowY = 'scroll';
      const plain = document.createElement('p');
      inner.append(plain);
      outer.append(inner);
      document.body.append(outer);
      return { outer, inner, plain };
    };
    const over = (target: Element): void => void target.dispatchEvent(new Event('pointerover', { bubbles: true }));

    it('marks every scroller under the pointer and unmarks it when the pointer moves to another area', () => {
      watchScrollActivity(document);
      const { outer, inner, plain } = scroller();
      over(plain);
      expect(outer.hasAttribute('data-scroll-hover')).toBe(true);
      expect(inner.hasAttribute('data-scroll-hover')).toBe(true);
      over(document.body);
      expect(outer.hasAttribute('data-scroll-hover')).toBe(false);
      expect(inner.hasAttribute('data-scroll-hover')).toBe(false);
    });

    it('never leaves a mark when the pointer leaves the document or the window', () => {
      watchScrollActivity(document);
      const first = scroller();
      over(first.plain);
      document.documentElement.dispatchEvent(new Event('mouseleave'));
      expect(first.inner.hasAttribute('data-scroll-hover')).toBe(false);
      over(first.plain);
      first.plain.dispatchEvent(new Event('pointerout', { bubbles: true }));
      expect(first.inner.hasAttribute('data-scroll-hover')).toBe(false);
      over(first.plain);
      window.dispatchEvent(new Event('blur'));
      expect(first.outer.hasAttribute('data-scroll-hover')).toBe(false);
    });
  });
});
