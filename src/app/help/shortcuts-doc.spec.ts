import type { Command, FixedShortcut } from '../keybindings';
import { buildShortcutsMarkdown } from './shortcuts-doc';

const cmd = (id: string, label: string, keybinding?: string, mouseButton?: number): Command => ({
  id,
  label,
  ...(keybinding !== undefined ? { keybinding } : {}),
  ...(mouseButton !== undefined ? { mouseButton } : {}),
  run: () => undefined,
});

const FIXED: readonly FixedShortcut[] = [
  { label: 'Find in note', chords: ['Mod+F'] },
  { label: 'Move line up / down', chords: ['Alt+ArrowUp', 'Alt+ArrowDown'] },
  { label: 'Autocomplete a tag', typed: '#' },
];

describe('buildShortcutsMarkdown', () => {
  it('lists the registry commands sorted by label with formatted chords', () => {
    const md = buildShortcutsMarkdown([
      cmd('note.save', 'Save', 'Mod+S'),
      cmd('note.new', 'New note', 'Mod+N'),
    ], FIXED);

    expect(md).toContain('# Keyboard shortcuts');
    expect(md.indexOf('| New note | Ctrl N |')).toBeGreaterThan(-1);
    expect(md).toContain('| Save | Ctrl S |');
    // Sorted: 'New note' before 'Save'.
    expect(md.indexOf('New note')).toBeLessThan(md.indexOf('| Save'));
  });

  it('marks the mouse side buttons next to the chord, and mouse-only rows without one', () => {
    const md = buildShortcutsMarkdown([
      cmd('doc.back', 'Go back', 'Alt+ArrowLeft', 3),
      cmd('doc.forward', 'Go forward', 'Alt+ArrowRight', 4),
      cmd('mouse.only', 'Mouse thing', undefined, 3),
    ], FIXED);

    expect(md).toContain('| Go back | Alt Left or the back mouse button |');
    expect(md).toContain('| Go forward | Alt Right or the forward mouse button |');
    expect(md).toContain('| Mouse thing | Back mouse button |');
  });

  it('prints an em dash for a command with no shortcut at all', () => {
    const md = buildShortcutsMarkdown([cmd('bare', 'Bare command')], FIXED);
    expect(md).toContain('| Bare command | None |');
  });

  it('carries the fixed rows of the registry (the editor keys) in their own section', () => {
    const md = buildShortcutsMarkdown([], FIXED);

    expect(md).toContain('## Editing');
    expect(md).toContain('| Ctrl F | Find in note |');
    expect(md).toContain('| Alt Up / Alt Down | Move line up / down |');
    expect(md).toContain('| # | Autocomplete a tag |');
    // No commands: the Commands table holds only the quick-capture row.
    const commandsSection = md.slice(md.indexOf('## Commands'), md.indexOf('## Editing'));
    expect(commandsSection).not.toContain('| New note');
  });

  it('lists the quick-capture hotkey the user chose, or none', () => {
    expect(buildShortcutsMarkdown([], FIXED)).toContain(
      '| Quick capture (system-wide, while Drey runs) | Ctrl Alt N |',
    );
    expect(buildShortcutsMarkdown([], FIXED, 'Mod+Alt+Q')).toContain('while Drey runs) | Ctrl Alt Q |');
    expect(buildShortcutsMarkdown([], FIXED, null)).toContain('while Drey runs) | None |');
  });
});
