import { DEFAULT_CAPTURE_CHORD } from '../../../shared/keybindings';
import { formatChord, formatFixedShortcut, type Command, type FixedShortcut } from '../keybindings';

/** The mouse side buttons of a command, appended to its chord. */
function mouseHint(command: Command): string {
  if (command.mouseButton === 3) {
    return ' or the back mouse button';
  }
  if (command.mouseButton === 4) {
    return ' or the forward mouse button';
  }
  return '';
}

/** A mouse-only command's whole shortcut column. */
function mouseLabel(command: Command): string {
  if (command.mouseButton === 3) {
    return 'Back mouse button';
  }
  if (command.mouseButton === 4) {
    return 'Forward mouse button';
  }
  return '\u2014';
}

/**
 * Builds the in-app keyboard shortcuts document (ADR-0070): the keybinding
 * registry as it exists RIGHT NOW -- base and plugin commands alike, so
 * the list always matches the command palette -- plus its fixed rows, the
 * editor's own keys (req-484: one list, `KeybindingService.fixed()`).
 * Pure: the caller supplies both, tests supply fakes.
 */
export function buildShortcutsMarkdown(
  commands: readonly Command[],
  fixed: readonly FixedShortcut[],
  capture: string | null = DEFAULT_CAPTURE_CHORD,
): string {
  const rows = [...commands].sort((a, b) => a.label.localeCompare(b.label));
  const lines: string[] = [
    '# Keyboard shortcuts',
    '',
    'Generated from this app\u2019s command registry \u2014 the same list the',
    'command palette (Ctrl Shift P) shows, so it always matches what this',
    'build can do. Change them in Settings → Keyboard shortcuts.',
    '',
    '## Commands',
    '',
    '| Command | Shortcut |',
    '| --- | --- |',
    `| Quick capture (system-wide, while Drey runs) | ${capture ? formatChord(capture) : '—'} |`,
  ];
  for (const command of rows) {
    const shortcut = command.keybinding
      ? formatChord(command.keybinding) + mouseHint(command)
      : mouseLabel(command);
    lines.push(`| ${command.label} | ${shortcut} |`);
  }
  lines.push(
    '',
    '## Editing',
    '',
    'The editor\u2019s own keys and the standard menu chords; they cannot be',
    'changed:',
    '',
    '| Shortcut | Action |',
    '| --- | --- |',
  );
  for (const row of fixed) {
    lines.push(`| ${formatFixedShortcut(row)} | ${row.label} |`);
  }
  lines.push('');
  return lines.join('\n');
}
