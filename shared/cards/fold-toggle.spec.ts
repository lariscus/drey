// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createFoldToggle, hiddenLinesOf, isWorthFolding, MIN_HIDDEN_LINES, wrapFoldHeading, type FoldBackPlace } from './fold-toggle';

const CLAMP = 3;

/** jsdom lays nothing out: the spec states the block's heights itself (24 px lines, a clamp of three). */
function lay(body: HTMLElement, lines: number): void {
  Object.defineProperty(body, 'scrollHeight', { configurable: true, value: lines * 24 });
  Object.defineProperty(body, 'clientHeight', { configurable: true, value: Math.min(lines, CLAMP) * 24 });
}

function mount(lines: number, kind: FoldBackPlace['kind'] = 'heading', expanded = false) {
  const root = document.createElement('section');
  const heading = wrapFoldHeading(document.createElement('h2'), 'head');
  const body = document.createElement('p');
  root.append(heading, body);
  document.body.append(root);
  lay(body, lines);
  const onToggle = vi.fn();
  const place: FoldBackPlace = kind === 'heading' ? { kind, heading } : { kind };
  const toggle = createFoldToggle({
    body,
    host: root,
    root,
    className: 'fold-toggle',
    openClass: 'is-open',
    foldedClass: 'is-folded',
    foldBack: place,
    moreLabel: (hidden) => `${hidden} more lines`,
    moreHint: 'Show all of Description',
    foldLabel: 'Fold Description',
    expanded,
    hiddenLines: () => hiddenLinesOf(body, CLAMP),
    onToggle,
  });
  toggle.measure();
  return { root, body, heading, toggle, onToggle };
}

describe('hidden lines', () => {
  it('counts the lines a clamp hides, and none when the text fits', () => {
    const { body } = mount(3 + 8);
    expect(hiddenLinesOf(body, CLAMP)).toBe(8);
    lay(body, 2);
    expect(hiddenLinesOf(body, CLAMP)).toBe(0);
  });

  it('worth folding from five hidden lines; one more line than that is never reachable, so there is no singular', () => {
    expect(MIN_HIDDEN_LINES).toBe(5);
    expect(isWorthFolding(4)).toBe(false);
    expect(isWorthFolding(5)).toBe(true);
  });
});

describe('the one fold of a clamped text', () => {
  it('leaves N+4 lines whole, with no control', () => {
    const { root, toggle } = mount(CLAMP + 4);
    expect(toggle.button.hidden).toBe(true);
    expect(toggle.foldBack.hidden).toBe(true);
    expect(root.classList.contains('is-whole')).toBe(true);
    expect(root.classList.contains('is-folded')).toBe(false);
  });

  it('folds N+5 lines: the text is faded and one row says 5 more lines', () => {
    const { root, body, toggle } = mount(CLAMP + 5);
    expect(toggle.button.hidden).toBe(false);
    expect(toggle.button.tagName).toBe('BUTTON');
    expect(toggle.button.type).toBe('button');
    expect(toggle.button.textContent).toBe('5 more lines');
    expect(toggle.button.title).toBe('Show all of Description');
    expect(toggle.button.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.button.getAttribute('aria-controls')).toBe(body.id);
    expect(toggle.button.querySelector('span[data-glyph]')).not.toBeNull();
    expect(root.classList.contains('is-folded')).toBe(true);
    expect(root.classList.contains('is-whole')).toBe(false);
    expect(toggle.foldBack.hidden).toBe(true);
  });

  it('takes its chevrons from the host and draws no SVG of its own', () => {
    const asked: string[] = [];
    const root = document.createElement('section');
    const body = document.createElement('p');
    root.append(body);
    createFoldToggle({
      body, host: root, root, className: 'f', openClass: 'o', foldedClass: 'x', foldBack: { kind: 'corner' },
      icon: (name) => {
        asked.push(name);
        return document.createElement('i');
      },
      moreLabel: () => '', moreHint: '', foldLabel: '', expanded: false, hiddenLines: () => 0,
    });
    expect(asked).toEqual(['chevron-down', 'chevron-up']);
    expect(root.querySelectorAll('svg')).toHaveLength(0);
  });

  it('opens by the row, folds back by the icon-only button, and the row is gone while open', () => {
    const { root, toggle, onToggle } = mount(CLAMP + 8);
    toggle.button.click();
    expect(toggle.isExpanded()).toBe(true);
    expect(onToggle).toHaveBeenLastCalledWith(true);
    expect(root.classList.contains('is-open')).toBe(true);
    expect(root.classList.contains('is-folded')).toBe(false);
    expect(toggle.button.hidden).toBe(true);
    expect(toggle.button.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.foldBack.hidden).toBe(false);
    expect(toggle.foldBack.title).toBe('Fold Description');
    expect(toggle.foldBack.getAttribute('aria-label')).toBe('Fold Description');
    expect(toggle.foldBack.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.foldBack.textContent).toBe('');

    toggle.foldBack.click();
    expect(toggle.isExpanded()).toBe(false);
    expect(onToggle).toHaveBeenLastCalledWith(false);
    expect(toggle.button.hidden).toBe(false);
    expect(toggle.button.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.foldBack.hidden).toBe(true);
  });

  it('opens by a click on the faded text, but not on a link inside it nor while it is open', () => {
    const { body, toggle } = mount(CLAMP + 8);
    const link = document.createElement('a');
    body.append(link);
    link.click();
    expect(toggle.isExpanded()).toBe(false);
    body.click();
    expect(toggle.isExpanded()).toBe(true);
    toggle.foldBack.click();
    lay(body, CLAMP + 8);
    toggle.measure();
    body.click();
    expect(toggle.isExpanded()).toBe(true);
  });

  it('puts the fold-back button in the heading row, in the corner, or below, as the host asks', () => {
    const heading = mount(CLAMP + 8, 'heading');
    expect(heading.toggle.foldBack.parentElement).toBe(heading.heading);
    expect(heading.heading.classList.contains('has-fold-back')).toBe(true);
    const corner = mount(CLAMP + 8, 'corner');
    expect(corner.toggle.foldBack.parentElement).toBe(corner.root);
    expect(corner.root.firstElementChild).toBe(corner.toggle.foldBack);
    const below = mount(CLAMP + 8, 'below');
    expect(below.toggle.foldBack.parentElement).toBe(below.root);
    expect(below.toggle.foldBack.previousElementSibling).toBe(below.toggle.button);
  });

  it('has neither control for a text that is not folded at all', () => {
    const { toggle } = mount(2);
    expect(toggle.button.hidden).toBe(true);
    expect(toggle.foldBack.hidden).toBe(true);
  });

  it('stays open when a rebuild starts expanded', () => {
    const { root, toggle } = mount(CLAMP + 8, 'heading', true);
    expect(toggle.isExpanded()).toBe(true);
    expect(root.classList.contains('is-open')).toBe(true);
    expect(toggle.button.hidden).toBe(true);
    expect(toggle.foldBack.hidden).toBe(false);
    toggle.measure();
    expect(toggle.isExpanded()).toBe(true);
    expect(toggle.foldBack.hidden).toBe(false);
  });

  it('keeps the block in view after folding and ends with no inline height left behind', () => {
    vi.useFakeTimers();
    const { body, toggle } = mount(CLAMP + 8);
    const scroll = vi.fn();
    body.scrollIntoView = scroll;
    toggle.button.click();
    expect(scroll).not.toHaveBeenCalled();
    toggle.foldBack.click();
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    vi.advanceTimersByTime(1000);
    expect(body.style.height).toBe('');
    expect(body.style.overflow).toBe('');
    vi.useRealTimers();
  });

  it('animates the height between the measured heights and releases it at the end', () => {
    vi.useFakeTimers();
    const { root, body, toggle } = mount(CLAMP + 8);
    Object.defineProperty(body, 'offsetHeight', { configurable: true, get: () => (root.classList.contains('is-open') ? 264 : 72) });
    toggle.button.click();
    expect(body.style.height).toBe('264px');
    expect(body.style.overflow).toBe('hidden');
    expect(body.style.transition).toContain('300ms');
    vi.advanceTimersByTime(1000);
    expect(body.style.height).toBe('');
    expect(body.style.overflow).toBe('');
    expect(body.style.transition).toBe('');
    vi.useRealTimers();
  });

  it('does not animate under prefers-reduced-motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const { root, body, toggle } = mount(CLAMP + 8);
    Object.defineProperty(body, 'offsetHeight', { configurable: true, get: () => (root.classList.contains('is-open') ? 264 : 72) });
    toggle.button.click();
    expect(body.style.height).toBe('');
    expect(body.style.transition).toBe('');
    vi.unstubAllGlobals();
  });
});
