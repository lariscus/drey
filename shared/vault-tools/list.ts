/**
 * `vault_list` (ADR-0071): what exists in the vault — paths, optionally
 * with each note's headings. A listing too long to be useful comes back
 * as folders with file counts, so the next call can narrow.
 */
import type { VaultFileEntry } from '../ipc-api';
import { splitSections } from '../heading-sections';
import { cleanPath, isUnder, ResolvedVaults, ScopedVault, ToolScope } from './scope';
import { heldByLinks } from './link-hold';
import { fail, McpToolResult, ok, plural, ToolVault } from './types';
import { gatedSummary } from './gated-summary';
import { openGaps } from './search-gaps';
import { unreadNote } from '../swept-note-index';
import { unreadFolders } from '../link-rewrite/vault-reading';

/** Most files one listing shows. */
export const LIST_MAX_FILES = 200;
/** Most notes whose headings one listing shows. */
export const LIST_MAX_HEADING_FILES = 60;

/** M-c: the files of a tree its listing marks as links (`VaultFileEntry.link`), vault-relative. */
function linkedFiles(entries: readonly VaultFileEntry[]): ReadonlySet<string> {
  const out = new Set<string>();
  const walk = (list: readonly VaultFileEntry[]): void => {
    for (const entry of list) {
      if (entry.link === true) {
        out.add(entry.relativePath.replace(/\\/g, '/'));
      }
      walk(entry.children ?? []);
    }
  };
  walk(entries);
  return out;
}

/** Every file of a tree, vault-relative, in tree order. */
export function flattenFiles(entries: readonly VaultFileEntry[]): string[] {
  const out: string[] = [];
  const walk = (list: readonly VaultFileEntry[]): void => {
    for (const entry of list) {
      if (entry.type === 'file') {
        out.push(entry.relativePath.replace(/\\/g, '/'));
      } else {
        walk(entry.children ?? []);
      }
    }
  };
  walk(entries);
  return out;
}

/**
 * A name pattern as a regular expression: `*` matches inside one path
 * segment, `**` across segments, `?` one character. A pattern without a
 * slash matches the file name in any folder.
 */
export function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i];
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        source += '.*';
        i++;
        if (glob[i + 1] === '/') {
          i++;
        }
      } else {
        source += '[^/]*';
      }
    } else if (ch === '?') {
      source += '[^/]';
    } else {
      source += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(glob.includes('/') ? `^${source}$` : `(^|/)${source}$`, 'i');
}

function headingLines(content: string): string[] {
  return splitSections(content.replace(/\r\n/g, '\n'))
    .filter((section) => section.level > 0)
    .map((section) => `  ${section.line}: ${'#'.repeat(section.level)} ${section.heading}`);
}

/** The folders directly under `base` with how many files each holds, plus the files directly in it. */
function summarize(files: readonly string[], base: string): { folders: string[]; direct: string[] } {
  const counts = new Map<string, number>();
  const direct: string[] = [];
  for (const file of files) {
    const rest = base === '' ? file : file.slice(base.length + 1);
    const slash = rest.indexOf('/');
    if (slash === -1) {
      direct.push(file);
    } else {
      const folder = (base === '' ? '' : `${base}/`) + rest.slice(0, slash);
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  }
  return {
    folders: [...counts.entries()].map(([folder, count]) => `${folder}/ (${plural(count, 'file')})`),
    direct,
  };
}

/** The files of a tree a call may be told of by their names, but for the folders its access holds back. */
function nameableFiles(scope: ToolScope, vaultId: string, tree: readonly VaultFileEntry[], folder: string): string[] {
  return flattenFiles(tree).filter((file) => isUnder(file, folder) && !scope.isProtected(file, vaultId) && !scope.isDenied(file, vaultId));
}

/** Those of `files` that a listing holds back for where they really lie. */
function heldOf(vault: ToolVault, scope: ToolScope, vaultId: string, tree: readonly VaultFileEntry[], files: readonly string[]): Promise<ReadonlySet<string>> {
  const links = linkedFiles(tree);
  return heldByLinks(vault, vaultId, files.map((path) => ({ path, link: links.has(path) })), scope.linkJudge(vaultId));
}

/** The files of one vault that fit `pattern`, exactly those `vault_list` names to the same call. */
export async function filesLike(vault: ToolVault, scope: ToolScope, vaultId: string, pattern: RegExp): Promise<string[]> {
  const tree = await vault.listFiles(vaultId);
  const released = nameableFiles(scope, vaultId, tree, '').filter((file) => pattern.test(file) && scope.isReleased(vaultId, file));
  const held = await heldOf(vault, scope, vaultId, tree, released);
  return released.filter((file) => !held.has(file));
}

async function listOne(
  vault: ToolVault,
  scope: ToolScope,
  target: ScopedVault,
  resolved: ResolvedVaults,
  folder: string,
  pattern: RegExp | null,
  withHeadings: boolean,
): Promise<string> {
  const tree = await vault.listFiles(target.id);
  const nameable = nameableFiles(scope, target.id, tree, folder);
  // req-817: a file the gate holds back is not listed; its folder is named once at the end. L5: a link is judged by
  // where it really lies, so a junction never shows the names of a folder the gate holds back. M-c: a summarised
  // listing names only the files directly in the folder, so only those are judged; with a pattern its counts would tell
  // what fits behind a link, so then all are. What is held back is said without regard to the pattern: a name that fits
  // only something closed must read like one that fits nothing.
  const released = nameable.filter((file) => (pattern === null || pattern.test(file)) && scope.isReleased(target.id, file));
  const summarised = released.length > LIST_MAX_FILES;
  const named = summarised && pattern === null ? released.filter((file) => !(folder === '' ? file : file.slice(folder.length + 1)).includes('/')) : released;
  const linked = await heldOf(vault, scope, target.id, tree, named);
  const all = released.filter((file) => !linked.has(file));
  const gated = gatedSummary(scope, target, nameable.filter((file) => !scope.isReleased(target.id, file) || (pattern === null && linked.has(file))), resolved.labelled);
  const unread = openGaps(scope, target.id, unreadFolders(tree), folder);
  const tail = [...gated, ...(unread > 0 ? [unreadNote(target.name, unread)] : [])];
  const where = `${resolved.labelled ? `${target.name} (${target.id})` : target.name}${folder === '' ? '' : `, ${folder}/`}`;
  if (all.length === 0) {
    return [`No ${gated.length === 0 ? '' : 'allowed '}files in ${where}.`, ...tail].join('\n');
  }
  const label = (file: string): string => scope.label(target, file, resolved.labelled);

  if (summarised) {
    const { folders, direct } = summarize(all, folder);
    const shown = direct.slice(0, LIST_MAX_FILES);
    // The subfolders' names and counts are shown too: every file under them counts as shown.
    all.forEach((file) => scope.disclose(target.id, file));
    return [
      `${plural(all.length, 'file')} in ${where} — too many to list. Folders:`,
      ...folders.map((line) => (resolved.labelled ? `${target.id}:${line}` : line)),
      ...(shown.length > 0 ? ['Files directly here:', ...shown.map(label)] : []),
      ...(direct.length > shown.length ? [`(+${direct.length - shown.length} more files here)`] : []),
      'Call vault_list again with `path` set to one of the folders, or with `glob`.',
      ...tail,
    ].join('\n');
  }

  const lines: string[] = [`${plural(all.length, 'file')} in ${where}:`];
  let headed = 0;
  for (const file of all) {
    scope.disclose(target.id, file);
    lines.push(label(file));
    if (withHeadings && /\.md$/i.test(file) && headed < LIST_MAX_HEADING_FILES && (await scope.readRefusal(target.id, file)) === null) {
      headed++;
      try {
        const { content } = await vault.readFile(file, target.id);
        // Judged again: the way to the file may have become a link after the first look.
        lines.push(...((await scope.readRefusal(target.id, file)) === null ? headingLines(content) : []));
      } catch {
        // An unreadable note still has its path in the listing.
      }
    }
  }
  if (withHeadings && all.filter((file) => /\.md$/i.test(file)).length > LIST_MAX_HEADING_FILES) {
    lines.push(
      `(headings shown for the first ${LIST_MAX_HEADING_FILES} notes — narrow with \`path\` or \`glob\` for the others)`,
    );
  }
  return [...lines, ...tail].join('\n');
}

export async function vaultList(
  vault: ToolVault,
  scope: ToolScope,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  const resolved = scope.many(args['vault']);
  if ('error' in resolved) {
    return fail(resolved.error);
  }
  const folder = cleanPath(args['path']);
  const glob = typeof args['glob'] === 'string' ? args['glob'].trim() : '';
  const pattern = glob !== '' ? globToRegExp(glob) : null;
  const blocks: string[] = [];
  for (const target of resolved.vaults) {
    blocks.push(
      await listOne(vault, scope, target, resolved, folder, pattern, args['headings'] === true),
    );
  }
  return ok(blocks.join('\n\n'));
}
