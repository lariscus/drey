// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachHoverCard, HOVER_CARD_HIDE_GRACE_MS, HOVER_CARD_SHOW_DELAY_MS, placeHoverCard } from './hover-card';

describe('the hover card (req-443)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const area = { left: 0, top: 0, right: 400, bottom: 600 };
  const card = { width: 200, height: 60 };

  it('goes below its anchor when there is room', () => {
    expect(placeHoverCard({ left: 20, top: 100, right: 120, bottom: 116 }, card, area)).toEqual({ left: 20, top: 120 });
  });

  it('flips above near the bottom, and stays inside the area sideways', () => {
    expect(placeHoverCard({ left: 300, top: 560, right: 380, bottom: 576 }, card, area)).toEqual({ left: 200, top: 496 });
  });

  it('lives in document.body only while it shows — the anchor keeps its own box', () => {
    const anchor = document.createElement('div');
    const record = document.createElement('div');
    document.body.append(anchor);
    attachHoverCard(anchor, record, () => area);
    expect(record.isConnected).toBe(false);
    anchor.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
    expect(record.parentElement).toBe(document.body);
    expect(anchor.contains(record)).toBe(false);
    anchor.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
    expect(record.isConnected).toBe(false);
    anchor.remove();
  });

  describe('hover intent (d-152)', () => {
    const setup = (): { anchor: HTMLElement; record: HTMLElement } => {
      const anchor = document.createElement('div');
      anchor.tabIndex = 0;
      document.body.appendChild(anchor);
      const record = document.createElement('div');
      attachHoverCard(anchor, record, () => area);
      return { anchor, record };
    };

    it('a quick pass across the anchor shows nothing', () => {
      const { anchor, record } = setup();
      anchor.dispatchEvent(new Event('mouseenter'));
      vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS - 1);
      anchor.dispatchEvent(new Event('mouseleave'));
      vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS * 2);
      expect(record.isConnected).toBe(false);
      anchor.remove();
    });

    it('resting on the anchor shows it, leaving hides it after the grace', () => {
      const { anchor, record } = setup();
      anchor.dispatchEvent(new Event('mouseenter'));
      vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
      expect(record.isConnected).toBe(true);
      anchor.dispatchEvent(new Event('mouseleave'));
      vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS - 1);
      expect(record.isConnected).toBe(true);
      vi.advanceTimersByTime(1);
      expect(record.isConnected).toBe(false);
      anchor.remove();
    });

    it('moving into the card keeps it open; leaving the card closes it', () => {
      const { anchor, record } = setup();
      anchor.dispatchEvent(new Event('mouseenter'));
      vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
      anchor.dispatchEvent(new Event('mouseleave'));
      vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS - 10);
      record.dispatchEvent(new Event('mouseenter'));
      vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS * 2);
      expect(record.isConnected).toBe(true);
      record.dispatchEvent(new Event('mouseleave'));
      vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
      expect(record.isConnected).toBe(false);
      anchor.remove();
    });

    it('keyboard focus shows it at once and blur hides it', () => {
      const { anchor, record } = setup();
      anchor.dispatchEvent(new Event('focus'));
      expect(record.isConnected).toBe(true);
      anchor.dispatchEvent(new Event('blur'));
      expect(record.isConnected).toBe(false);
      anchor.remove();
    });
  });

  it('req-851: Tab steps from the anchor into the card, Shift+Tab back, Escape closes it on the anchor', () => {
    const anchor = document.createElement('div');
    anchor.tabIndex = 0;
    document.body.appendChild(anchor);
    const record = document.createElement('div');
    const button = document.createElement('button');
    record.append(button);
    attachHoverCard(anchor, record, () => area);
    anchor.focus();
    expect(record.isConnected).toBe(true);
    const tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    anchor.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(button);
    expect(record.isConnected).toBe(true);
    // The pointer leaving does not close a card the keyboard is in.
    record.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
    expect(record.isConnected).toBe(true);
    const back = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
    button.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(anchor);
    expect(record.isConnected).toBe(true);
    anchor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }));
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(anchor);
    expect(record.isConnected).toBe(false);
    anchor.blur();
    anchor.remove();
  });

  it('req-556: never wider than the area it shows in — a narrow dock narrows it', () => {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);
    const record = document.createElement('div');
    attachHoverCard(anchor, record, () => ({ left: 40, top: 0, right: 300, bottom: 600 }));
    anchor.dispatchEvent(new Event('mouseenter'));
    vi.advanceTimersByTime(HOVER_CARD_SHOW_DELAY_MS);
    expect(record.style.maxWidth).toBe('260px');
    anchor.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(HOVER_CARD_HIDE_GRACE_MS);
    anchor.remove();
  });
});
