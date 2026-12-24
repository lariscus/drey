import { describe, expect, it } from 'vitest';
import { TERMINAL_KEPT_COMMANDS, insideTerminal, terminalKeyAction, type TerminalKeyLike } from './keys';

function key(spec: Partial<TerminalKeyLike> & { key: string }): TerminalKeyLike {
  return { type: 'keydown', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...spec };
}

describe('terminal key filter', () => {
  it('copies on Ctrl+C only while there is a selection, else interrupts the program', () => {
    expect(terminalKeyAction(key({ key: 'c', ctrlKey: true }), true)).toBe('copy');
    expect(terminalKeyAction(key({ key: 'c', ctrlKey: true }), false)).toBe('program');
  });

  it('pastes on Ctrl+V and always copies / pastes with Ctrl+Shift+C / V', () => {
    expect(terminalKeyAction(key({ key: 'v', ctrlKey: true }), false)).toBe('paste');
    expect(terminalKeyAction(key({ key: 'C', ctrlKey: true, shiftKey: true }), false)).toBe('copy');
    expect(terminalKeyAction(key({ key: 'V', ctrlKey: true, shiftKey: true }), true)).toBe('paste');
  });

  it('opens find on Ctrl+F', () => {
    expect(terminalKeyAction(key({ key: 'f', ctrlKey: true }), false)).toBe('find');
  });

  it('hands everything else to the program: key-ups, Alt and app chords like Ctrl+S or Ctrl+W', () => {
    expect(terminalKeyAction(key({ key: 'c', ctrlKey: true, type: 'keyup' }), true)).toBe('program');
    expect(terminalKeyAction(key({ key: 'c', ctrlKey: true, altKey: true }), true)).toBe('program');
    expect(terminalKeyAction(key({ key: 's', ctrlKey: true }), false)).toBe('program');
    expect(terminalKeyAction(key({ key: 'w', ctrlKey: true }), false)).toBe('program');
    expect(terminalKeyAction(key({ key: 'F1' }), false)).toBe('program');
    expect(terminalKeyAction(key({ key: 'a' }), false)).toBe('program');
  });

  it('keeps the palette, the quick switcher, the side dock toggles, Find and New terminal for Drey', () => {
    for (const id of ['palette.files', 'palette.commands', 'dock.toggleLeft', 'dock.toggleRight', 'search.open', 'terminal.new']) {
      expect(TERMINAL_KEPT_COMMANDS.has(id), id).toBe(true);
    }
    for (const id of ['note.save', 'note.new', 'help.manual', 'doc.back', 'view.zoomIn']) {
      expect(TERMINAL_KEPT_COMMANDS.has(id), id).toBe(false);
    }
  });

  it('tells a target inside a terminal host from one outside', () => {
    const inside = { closest: (selector: string) => (selector === '[data-drey-terminal]' ? {} : null) };
    const outside = { closest: () => null };
    expect(insideTerminal(inside as unknown as EventTarget)).toBe(true);
    expect(insideTerminal(outside as unknown as EventTarget)).toBe(false);
    expect(insideTerminal(null)).toBe(false);
  });
});
