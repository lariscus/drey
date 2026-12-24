// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildCheckBox, setCheckBox } from './check-box';

describe('the drawn task checkbox (req-473)', () => {
  it('is a 16 px box with the field-coloured 1.75 px border and radius 4', () => {
    const box = buildCheckBox(document, false);
    expect(box.className).toBe('check-box');
    expect(box.style.width).toBe('16px');
    expect(box.style.height).toBe('16px');
    expect(box.style.border).toContain('1.75px solid');
    expect(box.style.border).toContain('--field-border');
    expect(box.style.borderRadius).toBe('4px');
    expect(box.querySelector('svg')).toBeNull();
  });

  it('checked: the success green with a check in its label colour, never the accent (req-628)', () => {
    const box = buildCheckBox(document, true);
    expect(box.classList.contains('checked')).toBe(true);
    expect(box.style.background).toContain('--success');
    expect(box.style.border).toContain('--success');
    expect(box.style.color).toContain('--on-role');
    expect(box.getAttribute('style')).not.toContain('accent');
    expect(box.querySelector('svg path')?.getAttribute('d')).toBe('M20 6 9 17l-5-5');
  });

  it('flips both ways', () => {
    const box = buildCheckBox(document, true);
    setCheckBox(box, false);
    expect(box.classList.contains('checked')).toBe(false);
    expect(box.querySelector('svg')).toBeNull();
    expect(box.style.background).toBe('transparent');
    expect(box.style.border).toContain('--field-border');
  });
});
