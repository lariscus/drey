import { parseDocument } from 'yaml';
import { DEFAULT_CHATS_DIR, normalizeChatsDir, readChatsDir } from './chats-folder';
import { checkDocsFolder } from './docs-folder';
import { keptKeysOf } from './kept-keys';
import { readProjectLanguage } from './language';
import { DenyList } from './deny/deny-list';
import { NOTE_FOLDER_KEYS, readMainFolderPath, type NoteFolders } from './note-folders';
import { readForeign } from './foreign-marks';
import { readPiaAccess } from './pia-access';
import { isWorkspaceId } from './workspace-id';
import type {
  ParsedWorkspace,
  WorkspaceDefinition,
  WorkspaceDocs,
  WorkspaceFolder,
} from './workspace';
import { frontmatterBlock } from '../../../shared/frontmatter-end';
import { valuesAsWritten } from '../../../shared/frontmatter-problem';

/** What a file needs when its own keys are missing: the id and name Drey knows it by. */
export interface WorkspaceFallback {
  readonly id: string;
  readonly name: string;
}

/** The frontmatter's lines (undefined without one) and what follows; the workspace file accepts a byte order mark. */
function partsOf(text: string): { yaml: string | undefined; rest: string } {
  const bare = text.replace(/^\uFEFF/, '');
  const block = frontmatterBlock(bare);
  return block === null ? { yaml: undefined, rest: bare } : { yaml: block.yaml, rest: bare.slice(block.end) };
}

/**
 * Reads `.drey/workspace.md`: YAML frontmatter and the purpose as body.
 * Tolerant: a malformed file still yields a definition (the fallback's id
 * and name, no sources), and every key that failed its check is one
 * sentence in `problems`, so the workspace opens with its main folder.
 */
export function parseWorkspace(text: string, fallback: WorkspaceFallback): ParsedWorkspace {
  const problems: string[] = [];
  const { yaml, rest } = partsOf(text);
  const body = rest.replace(/\r\n/g, '\n').trim();
  let data: Record<string, unknown> = {};
  let access: Record<string, unknown> = {}; // the lists of access as YAML has them: a number is no pattern
  if (yaml !== undefined) {
    try {
      const doc = parseDocument(yaml);
      if (doc.errors.length > 0) {
        throw doc.errors[0]!;
      }
      const parsed = valuesAsWritten(doc, 'numbers'); // a name or a branch may be `1.10`
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
        access = doc.toJS() as Record<string, unknown>;
      } else if (parsed !== null && parsed !== undefined) {
        problems.push('The frontmatter is not a map of keys.');
      }
    } catch (error) {
      problems.push(`The frontmatter is not valid YAML: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    }
  } else if (text.trim() !== '') {
    problems.push('The file has no frontmatter.');
  }
  const definition: WorkspaceDefinition = {
    id: readId(data['id'], fallback.id, problems),
    name: readText(data['name']) || fallback.name,
    color: readColor(data['color'], problems),
    icon: readText(data['icon']),
    folders: readFolders(data, problems),
    ...readDocs(data['docs'], normalizeChatsDir(readText(data['chats'])), problems),
    ...readChats(data['chats'], problems),
    ...readNoteFolders(data, problems),
    ...readDeny(access['deny'], problems),
    ...readPiaAccess(access['pia'], problems),
    ...readForeign(access['foreign'], problems),
    ...readProjectLanguage(data['language'], problems),
    ...otherKeys(yaml),
    purpose: body,
  };
  return { definition, problems };
}

/** Every key `parseWorkspace` reads; the rest is kept as written (`WorkspaceDefinition.other`). */
const KNOWN_KEYS = new Set(['id', 'name', 'color', 'icon', 'folders', 'repositories', 'references', 'docs', 'chats', 'daily', 'templates', 'prompts', 'deny', 'pia', 'foreign', 'language']);

/** Those of `keys` a definition holds, each as it is written, value and all (`\n` line endings); undefined when they cannot be cut out. */
export function writtenKeys(text: string, keys: readonly string[]): Readonly<Record<string, string>> | undefined {
  const front = partsOf(text).yaml;
  // A frontmatter written as one `{…}` map cannot be cut key by key.
  if (front === undefined || front.trimStart().startsWith('{')) {
    return undefined;
  }
  try {
    const written = keptKeysOf(front, new Set()) ?? {};
    return Object.fromEntries(Object.entries(written).filter(([key]) => keys.includes(key)));
  } catch {
    return undefined;
  }
}

/** The keys this version does not know, as written, so a save never drops or rewrites what a newer Drey wrote. */
function otherKeys(front: string | undefined): { other?: Readonly<Record<string, string>> } {
  if (front === undefined) {
    return {};
  }
  try {
    const other = keptKeysOf(front, KNOWN_KEYS);
    return other === null ? {} : { other };
  } catch {
    return {}; // the YAML problem is already one line in `problems`
  }
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
}

function readId(value: unknown, fallback: string, problems: string[]): string {
  const id = readText(value);
  if (id === '') {
    return fallback;
  }
  if (!isWorkspaceId(id)) {
    problems.push(`"id: ${id}" is not a workspace id (lowercase letters, digits and dashes).`);
    return fallback;
  }
  return id;
}

function readColor(value: unknown, problems: string[]): string {
  const color = readText(value);
  if (color === '' || /^#[0-9a-fA-F]{6}$/.test(color)) {
    return color.toLowerCase();
  }
  problems.push(`"color: ${color}" is not a #rrggbb colour.`);
  return '';
}

function entriesOf(value: unknown, key: string, problems: string[]): [string, unknown][] {
  if (value === undefined || value === null) {
    return [];
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    problems.push(`"${key}" is not a map of names.`);
    return [];
  }
  return Object.entries(value as Record<string, unknown>).filter(([name]) => name.trim() !== '');
}

/**
 * `folders:` (req-703) — name → `{ path, url, branch, readonly }` — and the two keys older files hold:
 * `repositories:` reads as writable folders, `references:` as read-only ones. A name that appears twice keeps its first entry.
 */
function readFolders(data: Record<string, unknown>, problems: string[]): WorkspaceFolder[] {
  const found: WorkspaceFolder[] = [
    ...readFolderMap(data['folders'], 'folders', false, problems),
    ...readFolderMap(data['repositories'], 'repositories', false, problems),
    ...readFolderMap(data['references'], 'references', true, problems),
  ];
  const seen = new Set<string>();
  return found.filter((folder) => !seen.has(folder.name) && seen.add(folder.name));
}

function readFolderMap(value: unknown, key: string, readOnly: boolean, problems: string[]): WorkspaceFolder[] {
  return entriesOf(value, key, problems).map(([name, raw]): WorkspaceFolder => {
    const item = typeof raw === 'string' ? { path: raw } : typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const folderPath = readText(item['path']);
    const url = readText(item['url']);
    const branch = readText(item['branch']);
    return {
      name: name.trim(),
      ...(folderPath !== '' ? { path: folderPath } : {}),
      ...(url !== '' ? { url } : {}),
      ...(branch !== '' ? { branch } : {}),
      ...(readOnly || item['readonly'] === true ? { readOnly: true as const } : {}),
    };
  });
}

/**
 * `docs: <source>:<folder>`: a folder no agent may write is no document folder, and a source other than the main folder
 * is kept but gets no documents (ADR-0104). Either way `problems` says so.
 */
function readDocs(value: unknown, chatsDir: string, problems: string[]): { docs?: WorkspaceDocs } {
  const docs = readText(value);
  if (docs === '') {
    return {};
  }
  const at = docs.indexOf(':');
  const source = at < 0 ? 'main' : docs.slice(0, at).trim();
  const checked = checkDocsFolder((at < 0 ? docs : docs.slice(at + 1)).trim().replace(/^[\\/]/, ''), chatsDir);
  if (source === '' || !checked.ok) {
    problems.push(`"docs: ${docs}" is no document folder: ${checked.ok ? 'it is not <source>:<folder>' : checked.reason}.`);
    return {};
  }
  if (source !== 'main') {
    problems.push(`"docs: ${docs}" is not used: agents write documents into the main folder only (main:<folder>).`);
  }
  return { docs: { source, folder: checked.folder } };
}

/** `chats: <folder>` (req-599): kept only when it names a usable folder other than the default. */
function readChats(value: unknown, problems: string[]): { chats?: string } {
  const reading = readChatsDir(readText(value));
  if (!reading.ok) {
    problems.push(reading.problem);
    return {};
  }
  return reading.folder === DEFAULT_CHATS_DIR ? {} : { chats: reading.folder };
}

/** `daily:`, `templates:`, `prompts:` (req-600): each kept only when it names a usable folder. */
function readNoteFolders(data: Record<string, unknown>, problems: string[]): NoteFolders {
  const folders: { [key: string]: string } = {};
  for (const key of NOTE_FOLDER_KEYS) {
    const reading = readMainFolderPath(key, readText(data[key]));
    if (!reading.ok) {
      problems.push(reading.problem);
    } else if (reading.folder !== '') {
      folders[key] = reading.folder;
    }
  }
  return folders;
}

/**
 * `deny:` (req-676): a list of patterns, or one pattern as text. Each entry that does not read as a
 * pattern is left out with its sentence in `problems`; any other shape (a map, a switch, a number) is
 * refused whole — the built-in list holds either way, nothing here can take a path off it.
 */
function readDeny(value: unknown, problems: string[]): { deny?: readonly string[] } {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'string' && !Array.isArray(value)) {
    problems.push('"deny" is not a list of patterns; only the built-in deny list applies.');
    return {};
  }
  const list = new DenyList(typeof value === 'string' ? [value] : (value as unknown[]));
  problems.push(...list.problems);
  return list.added.length === 0 ? {} : { deny: list.added };
}
