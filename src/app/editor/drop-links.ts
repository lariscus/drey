import { imageExtension, pdfExtension } from '../../../shared/asset-name';
import { markdownLinkText } from '../../../shared/link-scan';
import { noteRelativeLink } from '../../../shared/note-link';
import { encodeLinkPath } from '../../../shared/vault-link';
import { NOTE_FILE } from '../../../shared/wikilinks';

/**
 * A Files-panel drop is a link, never the file's contents (req-598, owner
 * 2026-11-26): inserting a file's text is the Templates plugin's job alone.
 * Pure helpers the editor's drop handler (`image-paste.ts`) delegates to.
 */

/** The DataTransfer type carrying every dragged entry of a multi-selection, one doc key per line. */
export const VAULT_PATHS_DT_TYPE = 'application/x-drey-vault-paths';

/** One dragged vault file: its vault (absent for a legacy bare path) and vault-relative path. */
export interface VaultDropEntry {
  readonly vaultId: string | undefined;
  readonly path: string;
}

/** A link to insert: `embed` links (images, PDFs) go on their own line. */
export interface DropLink {
  readonly text: string;
  readonly embed: boolean;
}

/**
 * Parses doc keys (`vaultId::relativePath`, ADR-0051, or a bare path from an
 * older source), one per line. `::` cannot occur in a real path, so the
 * split is unambiguous.
 */
export function parseVaultDrop(payload: string): VaultDropEntry[] {
  return payload
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((key) => {
      const sep = key.indexOf('::');
      return sep > 0
        ? { vaultId: key.slice(0, sep), path: key.slice(sep + 2) }
        : { vaultId: undefined, path: key };
    });
}

/** The vault path as a wikilink target, `.md` left out -- the fallback where no index is at hand. */
export function notePathTarget(path: string): string {
  return path.replace(/\.md$/i, '');
}

/**
 * `[label](target)` / `![label](target)` for a path from the note's own folder: in `<...>` when it holds a space or a
 * parenthesis, with what would end or change the path escaped.
 */
export function markdownLink(label: string, target: string, embed: boolean): string {
  const brackets = /[ ()]/.test(target);
  const path = encodeLinkPath(target, brackets);
  return `${embed ? '!' : ''}${markdownLinkText(label, brackets ? `<${path}>` : path)}`;
}

/**
 * The link for one vault file dropped into the note at `notePath`:
 * - a note -> what `noteLink` writes (the `[[` completion's text), or
 *   `[[path]]` without `.md`;
 * - an image -> `![](rel)`, a PDF -> `![name.pdf](rel)` (embeds);
 * - any other file -> `[name.ext](rel)` (Office documents open in their own
 *   program on click, ADR-0066).
 */
export function vaultFileLink(
  path: string,
  notePath: string,
  noteLink?: (path: string) => string,
): DropLink {
  const name = path.split('/').pop() ?? path;
  if (NOTE_FILE.test(path)) {
    return { text: noteLink?.(path) ?? `[[${notePathTarget(path)}]]`, embed: false };
  }
  const rel = noteRelativeLink(notePath, path);
  if (imageExtension(path)) {
    return { text: markdownLink('', rel, true), embed: true };
  }
  if (pdfExtension(path)) {
    return { text: markdownLink(name, rel, true), embed: true };
  }
  return { text: markdownLink(name, rel, false), embed: false };
}
