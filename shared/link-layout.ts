import { normalizeRelative, resolveAssetRef } from './asset-refs';
import type { LinkRef } from './link-scan';
import { resolveVaultLink } from './vault-link';
import { NOTE_FILE, buildNoteIndex, resolveLinkTarget, type NoteIndex } from './wikilinks';

/**
 * The files of a vault at one moment and what a reference opens among them,
 * read exactly as the editor reads it. The planner of a rename
 * (`link-rewrite/plan.ts`) asks one layout before and one after the change.
 */
export class VaultLayout {
  /** Lowercase path to real path: vault paths compare like the OS does on Windows and macOS. */
  private readonly byKey = new Map<string, string>();
  private index: NoteIndex | null = null;

  /** `isIgnored`: whether git ignores a file (ADR-0116), one that is only added later too. */
  constructor(
    paths: readonly string[],
    private readonly isIgnored: (path: string) => boolean = () => false,
  ) {
    for (const path of paths) {
      this.byKey.set(path.toLowerCase(), path);
    }
  }

  add(path: string): void {
    this.byKey.set(path.toLowerCase(), path);
    this.index = null;
  }

  delete(path: string): void {
    this.byKey.delete(path.toLowerCase());
    this.index = null;
  }

  has(path: string): boolean {
    return this.byKey.has(path.toLowerCase());
  }

  /** What a wiki link in `note` opens. */
  wikilink(target: string, note: string): string | null {
    return resolveLinkTarget(target, note, this.names());
  }

  /** What a Markdown link in `note` opens. */
  link(target: string, note: string): string | null {
    return resolveVaultLink(note, target, (path) => this.byKey.get(path.toLowerCase()) ?? null);
  }

  /** The file a reference in `note` opens or shows, or null. */
  resolve(ref: LinkRef, note: string): string | null {
    switch (ref.kind) {
      case 'link':
        return this.link(ref.target, note);
      case 'wikilink':
        return this.wikilink(ref.target, note);
      case 'wiki-embed': {
        const asset = this.asset(ref.target, note);
        return asset !== null && !NOTE_FILE.test(asset) ? asset : this.wikilink(ref.target, note);
      }
      default:
        return this.asset(ref.target, note) ?? this.asset(withoutFragment(ref.target), note);
    }
  }

  /** What stands behind the path in an embed (`#page=2`); '' when the whole target is a file's name (`a #1.png`). */
  fragmentOf(ref: LinkRef, note: string): string {
    const embeds = ref.kind === 'embed' || ref.kind === 'html';
    return embeds && this.asset(ref.target, note) === null ? ref.target.slice(withoutFragment(ref.target).length) : '';
  }

  private names(): NoteIndex {
    if (this.index === null) {
      const paths = [...this.byKey.values()];
      this.index = buildNoteIndex(
        paths.filter((path) => NOTE_FILE.test(path)),
        paths.filter((path) => !NOTE_FILE.test(path)),
        this.isIgnored,
      );
    }
    return this.index;
  }

  /** The first candidate of the shared embed chain that exists. */
  private asset(url: string, note: string): string | null {
    const ref = resolveAssetRef(note, url);
    if (ref.kind !== 'vault') {
      return null;
    }
    for (const candidate of ref.candidates) {
      const hit = this.byKey.get(candidate.toLowerCase());
      if (hit !== undefined) {
        return hit;
      }
    }
    return null;
  }
}

export function dirOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

function withoutFragment(url: string): string {
  return url.replace(/[#?][\s\S]*$/, '');
}

/** Whether both name the same file. */
export function samePath(a: string | null, b: string | null): boolean {
  return a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
}

function decoded(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/**
 * Where an attachment found relative to its note belongs once the note
 * lives at `newNote`: the same offset from the new folder. `null` when
 * the reference did not resolve from the note's folder (a path from the top
 * of the vault and a wiki link by name keep resolving from anywhere) or
 * would leave the vault.
 */
export function travelTarget(oldNote: string, newNote: string, ref: LinkRef, asset: string): string | null {
  if (ref.kind === 'wikilink') {
    return null;
  }
  const join = (dir: string, rel: string): string | null =>
    normalizeRelative(dir !== '' ? `${dir}/${rel}` : rel);
  const urls = ref.kind === 'link' ? [ref.target] : [ref.target, withoutFragment(ref.target)];
  for (const u of new Set(urls.flatMap((url) => [url, decoded(url)]))) {
    const forms = ref.kind !== 'link' && !u.includes('/') ? [u, `attachments/${u}`] : [u];
    for (const form of forms) {
      if (samePath(join(dirOf(oldNote), form), asset)) {
        return join(dirOf(newNote), form);
      }
    }
  }
  return null;
}

/** `to` as seen from the folder `fromDir` (`../` steps where needed). */
export function relativePath(fromDir: string, to: string): string {
  const a = fromDir === '' ? [] : fromDir.split('/');
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i].toLowerCase() === b[i].toLowerCase()) {
    i++;
  }
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}
