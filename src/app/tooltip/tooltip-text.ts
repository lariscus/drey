/** What a tooltip shows: the name and, dimmed beside it, the shortcut (req-415, board *Polish* 4). */
export interface TooltipText {
  readonly name: string;
  readonly shortcut: string | null;
}

const SHORTCUT = /^(?:(?:Ctrl|Control|Cmd|Alt|Shift|Mod|Meta|Win)[+ ])+\S+$|^F\d{1,2}$|^(?:Enter|Esc|Escape|Del|Delete|Tab)$/i;

/**
 * Splits a `title` such as `Bold (Ctrl+B)` into name and shortcut. A trailing
 * parenthesis counts as a shortcut only when it reads like one; `shortcut`
 * (the `data-shortcut` attribute) wins when given.
 */
export function parseTooltip(title: string, shortcut?: string | null): TooltipText {
  const trimmed = title.trim();
  if (shortcut !== undefined && shortcut !== null && shortcut !== '') {
    return { name: trimmed, shortcut };
  }
  const match = /^(.*?)\s*\(([^()]+)\)$/.exec(trimmed);
  if (match !== null && match[1] !== '' && SHORTCUT.test(match[2].trim())) {
    return { name: match[1], shortcut: match[2].trim() };
  }
  return { name: trimmed, shortcut: null };
}
