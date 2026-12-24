/**
 * The folders a workspace names inside its main folder (req-600): where the
 * daily notes, the templates and the prompts live. `daily:`, `templates:` and
 * `prompts:` in the definition; absent means "the device's setting" — the app
 * config's `daily.dir`, `templates.dir`, `templates.promptsDir` — so an
 * existing setup changes nothing until the folder is edited on the workspace.
 * The chats folder (req-599, `chats-folder.ts`) reads through the same rules.
 */

/** The definition's note-folder keys (req-600); `chats` keeps its own default (`chats-folder.ts`). */
export const NOTE_FOLDER_KEYS = ['daily', 'templates', 'prompts'] as const;

export type NoteFolderKey = (typeof NOTE_FOLDER_KEYS)[number];

/** The note folders a definition names, each normalized; an absent key falls back to the device. */
export type NoteFolders = { readonly [K in NoteFolderKey]?: string };

/** A normalized folder (`''` when nothing was written), or why the written one cannot be used. */
export type MainFolderPathReading = { readonly ok: true; readonly folder: string } | { readonly ok: false; readonly problem: string };

const WINDOWS_ILLEGAL = /[<>:"|?*\x00-\x1f]/;

/** Why one segment cannot be part of the folder, or null. */
export function segmentProblem(segment: string): string | null {
  if (segment === '.' || segment === '..') {
    return 'it leaves the main folder';
  }
  if (segment.startsWith('.')) {
    return 'a dot-folder is hidden';
  }
  if (segment.endsWith(' ') || segment.endsWith('.')) {
    return 'a folder name cannot end in a space or a dot';
  }
  if (WINDOWS_ILLEGAL.test(segment)) {
    return 'it holds a character Windows does not allow';
  }
  if (segment.toLowerCase() === 'tickets') {
    return 'the folder name "tickets" is reserved';
  }
  return null;
}

/**
 * Reads a folder written under `key` (`chats`, `daily`, …): trimmed, `\` → `/`,
 * repeated and outer slashes dropped (a leading `/` means the main folder),
 * spaces inside names kept. Empty reads as `''`.
 * Refused: a drive letter, a UNC path (`\\server`), `.`/`..`, a dot-folder, a name
 * ending in a space or dot, a character Windows forbids, a `tickets` folder.
 */
export function readMainFolderPath(key: string, written: string): MainFolderPathReading {
  const raw = written.trim();
  if (raw === '') {
    return { ok: true, folder: '' };
  }
  const slashed = raw.replace(/\\/g, '/');
  if (slashed.startsWith('//') || /^[a-zA-Z]:/.test(slashed)) {
    return { ok: false, problem: `"${key}: ${raw}" is not a folder inside the main folder.` };
  }
  const segments = slashed.split('/').filter((segment) => segment !== '');
  for (const segment of segments) {
    const why = segmentProblem(segment);
    if (why !== null) {
      return { ok: false, problem: `"${key}: ${raw}" cannot be used: ${why}.` };
    }
  }
  return { ok: true, folder: segments.join('/') };
}
