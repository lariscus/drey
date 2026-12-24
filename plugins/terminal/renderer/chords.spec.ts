import { describe, expect, it } from 'vitest';
import { panelChord, type ChordKey } from './chords';

function key(code: string, mods: Partial<ChordKey> = {}): ChordKey {
  return { type: 'keydown', code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods };
}

describe('terminal panel chords (req-601b, the Windows Terminal set)', () => {
  it('splits with Alt+Shift+= and Alt+Shift+-', () => {
    expect(panelChord(key('Equal', { altKey: true, shiftKey: true }))).toEqual({ kind: 'split', direction: 'right' });
    expect(panelChord(key('Minus', { altKey: true, shiftKey: true }))).toEqual({ kind: 'split', direction: 'down' });
  });

  it('moves focus with Alt+arrow and closes the pane with Ctrl+Shift+W', () => {
    expect(panelChord(key('ArrowLeft', { altKey: true }))).toEqual({ kind: 'focus', direction: 'left' });
    expect(panelChord(key('KeyW', { ctrlKey: true, shiftKey: true }))).toEqual({ kind: 'close-pane' });
  });

  it('cycles tabs with Ctrl+Tab, Ctrl+Shift+Tab and Ctrl+PageDown / PageUp', () => {
    expect(panelChord(key('Tab', { ctrlKey: true }))).toEqual({ kind: 'cycle', offset: 1 });
    expect(panelChord(key('Tab', { ctrlKey: true, shiftKey: true }))).toEqual({ kind: 'cycle', offset: -1 });
    expect(panelChord(key('PageUp', { ctrlKey: true }))).toEqual({ kind: 'cycle', offset: -1 });
  });

  it('lets everything else through: plain keys, Ctrl+W, key-ups', () => {
    expect(panelChord(key('KeyA'))).toBeNull();
    expect(panelChord(key('KeyW', { ctrlKey: true }))).toBeNull();
    expect(panelChord({ ...key('Equal', { altKey: true, shiftKey: true }), type: 'keyup' })).toBeNull();
  });
});
