// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { LOADING_DELAY_MS, createStateElement } from './state-dom';

const icon = (name: string): SVGElement => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.dataset['icon'] = name;
  return svg;
};

describe('createStateElement', () => {
  it('empty: an upright line and the action', () => {
    const run = vi.fn();
    const node = createStateElement({ kind: 'empty', text: 'No comments.', action: { label: 'Comment', icon: 'message-square', run } }, icon);
    expect(node.querySelector('.state-line')?.textContent).toBe('No comments.');
    const button = node.querySelector('button');
    expect(button?.className).toBe('btn quiet');
    expect(button?.querySelector('svg')?.dataset['icon']).toBe('message-square');
    button?.click();
    expect(run).toHaveBeenCalledOnce();
  });

  it('loading: three placeholders and no visible text', () => {
    const node = createStateElement({ kind: 'loading', text: 'Loading' }, icon);
    expect(node.querySelectorAll('.state-skeleton')).toHaveLength(3);
    expect(node.textContent).toBe('');
    expect(node.getAttribute('aria-label')).toBe('Loading');
  });

  it('loading: stays unseen for the first 400 ms, so a load that resolves in time never flashes (req-451)', () => {
    vi.useFakeTimers();
    try {
      const node = createStateElement({ kind: 'loading' }, icon);
      expect(LOADING_DELAY_MS).toBe(400);
      expect(node.classList.contains('is-pending')).toBe(true);
      vi.advanceTimersByTime(LOADING_DELAY_MS - 1);
      expect(node.classList.contains('is-pending')).toBe(true);
      vi.advanceTimersByTime(1);
      expect(node.classList.contains('is-pending')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('empty and failed show at once', () => {
    expect(createStateElement({ kind: 'empty', text: 'None.' }, icon).classList.contains('is-pending')).toBe(false);
    expect(createStateElement({ kind: 'failed', text: 'No.' }, icon).classList.contains('is-pending')).toBe(false);
  });

  it('failed: one sentence with the alert glyph and a plain Retry button', () => {
    const node = createStateElement({ kind: 'failed', text: 'The model did not answer.', action: { label: 'Retry', run: () => undefined } }, icon);
    expect(node.getAttribute('role')).toBe('alert');
    expect(node.querySelector('.state-line svg')?.getAttribute('data-icon')).toBe('circle-alert');
    expect(node.querySelector('button')?.className).toBe('btn');
  });
});
