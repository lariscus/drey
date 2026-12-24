import { describe, expect, it } from 'vitest';
import { ANSI_SLOTS, terminalTheme, withAlpha } from './theme';

const TOKENS: Record<string, string> = {
  '--surface-content': ' #141518',
  '--text-2': '#d0d2d5',
  '--accent': '#6eaff7',
  '--text-primary': '#ffffff',
  ...Object.fromEntries(ANSI_SLOTS.map((_, index) => [`--term-ansi-${index}`, `#0000${index.toString(16).padStart(2, '0')}`])),
};

describe('terminal theme from the tokens', () => {
  it('maps the surface, the body ink and the accent', () => {
    const theme = terminalTheme((name) => TOKENS[name] ?? '', 'dark');
    expect(theme.background).toBe('#141518');
    expect(theme.foreground).toBe('#d0d2d5');
    expect(theme.cursor).toBe('#6eaff7');
    expect(theme.cursorAccent).toBe('#141518');
    expect(theme.selectionBackground).toBe('rgba(110, 175, 247, 0.28)');
  });

  it('takes the selection quieter in Light', () => {
    expect(terminalTheme((name) => TOKENS[name] ?? '', 'light').selectionBackground).toBe('rgba(110, 175, 247, 0.18)');
  });

  it('fills the sixteen ANSI slots from --term-ansi-0 … --term-ansi-15 in order', () => {
    const theme = terminalTheme((name) => TOKENS[name] ?? '', 'dark');
    expect(theme.black).toBe('#000000');
    expect(theme.red).toBe('#000001');
    expect(theme.white).toBe('#000007');
    expect(theme.brightBlack).toBe('#000008');
    expect(theme.brightWhite).toBe('#00000f');
  });

  it('draws the scrollbar thumb like the app scrollbars (req-415)', () => {
    const theme = terminalTheme((name) => TOKENS[name] ?? '', 'dark');
    expect(theme.scrollbarSliderBackground).toBe('rgba(255, 255, 255, 0.22)');
    expect(theme.scrollbarSliderHoverBackground).toBe('rgba(255, 255, 255, 0.38)');
  });

  it('turns hex into rgba and leaves other colours alone', () => {
    expect(withAlpha('#fff', 0.5)).toBe('rgba(255, 255, 255, 0.5)');
    expect(withAlpha('rgb(1, 2, 3)', 0.5)).toBe('rgb(1, 2, 3)');
  });
});
