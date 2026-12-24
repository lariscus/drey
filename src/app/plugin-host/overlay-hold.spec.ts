import { OverlayGuardService } from '../services/overlay-guard.service';
import { holdWhileShown } from './overlay-hold';

describe('holdWhileShown', () => {
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

  function shown(): { guard: OverlayGuardService; menu: HTMLElement; end: () => void } {
    const guard = new OverlayGuardService();
    const menu = document.createElement('div');
    document.body.append(menu);
    return { guard, menu, end: holdWhileShown(menu, () => guard.acquire()) };
  }

  it('holds until the menu is taken off the page, by whom ever', async () => {
    const { guard, menu } = shown();
    document.body.append(document.createElement('p'));
    await settle();
    expect(guard.suppressed()).toBe(true);
    menu.remove();
    await settle();
    expect(guard.suppressed()).toBe(false);
  });

  it('ends when the menu is hidden', async () => {
    const { guard, menu } = shown();
    menu.hidden = true;
    await settle();
    expect(guard.suppressed()).toBe(false);
  });

  it('ends when the panel the menu stands in is folded away, and says so', async () => {
    const guard = new OverlayGuardService();
    const [dock, frame, menu] = ['div', 'div', 'div'].map((tag) => document.createElement(tag));
    dock.append(frame);
    frame.append(menu);
    document.body.append(dock);
    const onEnd = vi.fn();
    holdWhileShown(menu, () => guard.acquire(), onEnd);
    dock.className = 'wide';
    await settle();
    expect(guard.suppressed()).toBe(true);
    const sheet = document.createElement('style');
    sheet.textContent = '.folded { display: none; }';
    document.head.append(sheet);
    dock.classList.add('folded');
    await settle();
    expect(guard.suppressed()).toBe(false);
    expect(onEnd.mock.calls).toEqual([[true]]);
    sheet.remove();
    dock.remove();
  });

  it('ends early when asked, once', async () => {
    const { guard, menu, end } = shown();
    const other = guard.acquire();
    end();
    menu.remove();
    await settle();
    expect(guard.suppressed()).toBe(true);
    other();
    expect(guard.suppressed()).toBe(false);
  });
});
