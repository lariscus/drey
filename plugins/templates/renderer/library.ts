import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { substitutePlaceholders } from '../../../shared/placeholders';
import { formatDate, formatDateTime, formatTime } from '../../../shared/timestamp';
import { ENTRY_TEMPLATE_FILE } from '../../../shared/config/schema';
import { stripFrontmatter } from './pure.js';
import { readRecent, renamedPaths, writeRecent } from './recents.js';
import { foldText } from '../../../shared/section-search/fold.js';

/**
 * The template library, plugin-side: the configured vault folder
 * rendered as a category tree, recents tracking, and insert-at-cursor.
 * Ported from `src/app/templates/template-library.service.ts` — the logic is
 * identical, the host access goes through the plugin API.
 */

export interface TemplateEntry {
  name: string;
  /** Vault-relative path, forward-slash, e.g. `templates/meetings/1-1.md`. */
  relativePath: string;
}

export interface TemplateCategory {
  name: string;
  path: string;
  templates: TemplateEntry[];
  children: TemplateCategory[];
}

/** The note an insert is meant for. */
export interface InsertTarget {
  readonly path: string;
  readonly vaultId: string | null;
}

const RECENT_MAX = 5;
const GENERAL = 'General';

/**
 * The tree without what is not a template (req-527): the prompts folder,
 * wherever it sits inside the library (`templates.promptsDir`, default
 * `templates/prompts`), and the entry block `<dir>/entry.md`. A General
 * category left empty by that goes too.
 */
export function pruneReserved(
  categories: readonly TemplateCategory[],
  dir: string,
  promptsDir: string,
): TemplateCategory[] {
  const entryPath = `${dir}/${ENTRY_TEMPLATE_FILE}`;
  const walk = (cats: readonly TemplateCategory[]): TemplateCategory[] =>
    cats
      .filter((category) => category.path !== promptsDir)
      .map((category) => ({
        ...category,
        templates: category.templates.filter((entry) => entry.relativePath !== entryPath),
        children: walk(category.children),
      }))
      .filter((category) => category.path !== dir || category.templates.length > 0);
  return walk(categories);
}

interface FileNode {
  name: string;
  relativePath: string;
  type: 'file' | 'directory';
  children?: FileNode[];
}

function isMarkdown(entry: FileNode): boolean {
  return entry.type === 'file' && /\.md$/i.test(entry.name);
}

function labelOf(entry: FileNode): string {
  return entry.name.replace(/\.md$/i, '');
}

function byName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

function findDir(tree: readonly FileNode[], dir: string): FileNode | null {
  for (const entry of tree) {
    if (entry.type !== 'directory') {
      continue;
    }
    if (entry.relativePath === dir) {
      return entry;
    }
    if (dir.startsWith(entry.relativePath + '/') && entry.children) {
      const hit = findDir(entry.children, dir);
      if (hit) {
        return hit;
      }
    }
  }
  return null;
}

function toCategory(node: FileNode): TemplateCategory {
  const children = node.children ?? [];
  return {
    name: node.name,
    path: node.relativePath,
    templates: children.filter(isMarkdown).map(toEntry).sort(byName),
    children: children.filter((c) => c.type === 'directory').map(toCategory).sort(byName),
  };
}

function toEntry(entry: FileNode): TemplateEntry {
  return { name: labelOf(entry), relativePath: entry.relativePath };
}

function buildCategories(root: FileNode, dir: string): TemplateCategory[] {
  const children = root.children ?? [];
  const loose = children.filter(isMarkdown).map(toEntry).sort(byName);
  const subs = children
    .filter((c) => c.type === 'directory')
    .map(toCategory)
    .sort(byName);
  const general: TemplateCategory[] =
    loose.length > 0 ? [{ name: GENERAL, path: dir, templates: loose, children: [] }] : [];
  return [...general, ...subs];
}

export function flatten(categories: readonly TemplateCategory[]): TemplateEntry[] {
  const out: TemplateEntry[] = [];
  const walk = (cats: readonly TemplateCategory[]): void => {
    for (const cat of cats) {
      out.push(...cat.templates);
      walk(cat.children);
    }
  };
  walk(categories);
  return out;
}

/** The library state one plugin instance carries: dir, tree, recents, listeners. */
export class TemplateLibrary {
  dir = 'templates';
  promptsDir = 'templates/prompts';
  categories: TemplateCategory[] = [];
  recentPaths: string[] = readRecent();
  private readonly listeners = new Set<() => void>();

  constructor(readonly api: DreyPluginApi) {}

  /** Re-reads the configured folder + file tree; notifies the UI. */
  async reload(): Promise<void> {
    try {
      const config = await this.api.appConfig.get();
      this.dir = config.templates.dir;
      this.promptsDir = config.templates.promptsDir;
      const tree = await this.api.vault.listFiles();
      const root = findDir(tree, this.dir);
      this.categories = root ? buildCategories(root, this.dir) : [];
    } catch {
      this.categories = [];
    }
    this.notify();
  }

  get all(): TemplateEntry[] {
    return flatten(this.categories);
  }

  /** The tree without the prompts folder and `entry.md` (see `pruneReserved`). */
  get noteCategories(): TemplateCategory[] {
    return pruneReserved(this.categories, this.dir, this.promptsDir);
  }

  /** Every plain template, flat -- `all` minus the prompts and the entry block. */
  get noteTemplates(): TemplateEntry[] {
    return flatten(this.noteCategories);
  }

  /** The last few inserted templates that still exist, most-recent first. */
  get recent(): TemplateEntry[] {
    const known = this.noteTemplates;
    return this.recentPaths
      .map((p) => known.find((t) => t.relativePath === p))
      .filter((t): t is TemplateEntry => t !== undefined)
      .slice(0, RECENT_MAX);
  }

  /** Shows the recent list as leading entries of the flat list (picker order). */
  orderedForPicker(): TemplateEntry[] {
    const recent = this.recent;
    const recentPaths = new Set(recent.map((t) => t.relativePath));
    const all = this.noteTemplates;
    const rest = all.filter((t) => !recentPaths.has(t.relativePath));
    return recent.length > 0 ? [...recent, ...rest] : all;
  }

  filter(query: string): TemplateEntry[] {
    const q = foldText(query.trim());
    if (q === '') {
      return this.orderedForPicker();
    }
    return this.noteTemplates.filter(
      (t) => foldText(t.name).includes(q) || foldText(t.relativePath).includes(q),
    );
  }

  /** The note a template would go into now; null when no text document is active. */
  target(): InsertTarget | null {
    const active = this.api.documents.active();
    return active === null || active.kind !== 'text' ? null : { path: active.path, vaultId: active.vaultId };
  }

  /**
   * Reads the template, strips frontmatter, substitutes placeholders, and
   * inserts at the cursor of `into`, the note the picker was opened for --
   * or not at all. Returns false with a message that says why.
   */
  async insert(relativePath: string, into = this.target()): Promise<{ ok: boolean; message?: string }> {
    const noNote = { ok: false, message: 'Open a note before inserting a template.' };
    if (into === null) {
      return noNote;
    }
    const body = await this.render(relativePath, into.path);
    if (body === null) {
      return { ok: false, message: this.api.i18n.t('templates.unreadable') };
    }
    const now = this.target();
    if (now === null || now.path !== into.path || now.vaultId !== into.vaultId) {
      return { ok: false, message: this.api.i18n.t('templates.note_changed') };
    }
    if (!this.api.documents.insertAtCursor(body)) {
      return noNote;
    }
    this.pushRecent(relativePath);
    return { ok: true };
  }

  /**
   * The template as it would be inserted right now: frontmatter stripped,
   * placeholders filled against `notePath`, else the active note. Used by `insert`, the
   * slash menu and the hover previews; null when the file cannot be read.
   */
  async render(relativePath: string, notePath = this.api.documents.active()?.path ?? ''): Promise<string | null> {
    try {
      const file = await this.api.vault.readFile(relativePath);
      return substitutePlaceholders(stripFrontmatter(file.content), this.placeholders(notePath));
    } catch {
      return null;
    }
  }

  /** Records a template inserted outside `insert` (the slash menu) in the recents. */
  markUsed(relativePath: string): void {
    this.pushRecent(relativePath);
  }

  private placeholders(activePath: string): Record<string, string> {
    const now = new Date();
    const title = (activePath.split('/').pop() ?? '').replace(/\.md$/i, '');
    return {
      date: formatDate(now),
      time: formatTime(now),
      datetime: formatDateTime(now),
      title,
    };
  }

  /** A file or folder was renamed or moved: the recents under it follow. */
  followRename({ from, to }: { readonly from: string; readonly to: string }): void {
    const moved = renamedPaths(this.recentPaths, from, to);
    if (moved !== this.recentPaths) {
      this.recentPaths = moved;
      writeRecent(moved);
      this.notify();
    }
  }

  private pushRecent(relativePath: string): void {
    this.recentPaths = [relativePath, ...this.recentPaths.filter((p) => p !== relativePath)].slice(
      0,
      RECENT_MAX,
    );
    writeRecent(this.recentPaths);
    this.notify();
  }

  /** UI change notification (tree/recents changed). */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
