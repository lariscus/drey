import { readPiaAccess, type PiaAccess } from './pia-access';
import { readForeign } from './foreign-marks';
import { projectLanguageOf, type ProjectLanguage } from './language';
import type { SourceKind, WorkspaceDocs } from './workspace';

/**
 * The workspaces as Drey hands them to its other programs (ADR-0116):
 * the engine config key {@link WORKSPACES_KEY} holds every workspace this
 * device knows, resolved on this device — absolute paths, located folders,
 * the vault id each folder carries here. Drey Service and the board read it
 * (with Drey closed too, the last list Drey wrote); the phone sees only ids,
 * names, colours and purposes, never paths.
 */
export const WORKSPACES_KEY = 'workspaces.registered';

/** One folder of a registered workspace. */
export interface RegisteredSource {
  /** Unique in the workspace; the main folder's is the workspace's name. */
  readonly name: string;
  readonly kind: SourceKind;
  /** Absolute, on this device. */
  readonly path: string;
  /** Where `path` really lies, when a link or another spelling leads there; and, by a rule's folder in it, where that one does (`PlacedSource`). */
  readonly real?: string;
  readonly inner?: Readonly<Record<string, string>>;
  /** The vault id this folder carries in Drey's registry (`vaults.registered`). */
  readonly vaultId: string;
  /** Its registered name there — unique across every workspace; absent = `name`. */
  readonly vaultName?: string;
  readonly exists: boolean;
  readonly url?: string;
  readonly branch?: string;
}

/** One workspace as the key holds it, without its access lists: the folders and what they are called. */
export interface RegisteredWorkspace {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** One emoji, '' = none (req-508). */
  readonly icon: string;
  readonly purpose: string;
  readonly active: boolean;
  readonly docs?: WorkspaceDocs;
  /** The main folder's chats folder (req-599), normalized; absent = `chats`. */
  readonly chats?: string;
  /** Main folder first, then the other folders (repositories, plain folders, read-only ones). */
  readonly sources: readonly RegisteredSource[];
  /** The workspace's own ticket store, `<main folder>/.drey/tickets`, absolute (req-508c). */
  readonly ticketStore?: string;
  /** req-934: the project language (`language:` of the workspace file); absent = English. */
  readonly language?: ProjectLanguage;
  /** Its main folder is the notes folder, seen beside every project: `only` = nothing but that, so no project; `also` = a project too. */
  readonly notes?: 'only' | 'also';
  /** Where its skills lie (ADR-0235); absent: sent by a Drey that did not say. */
  readonly skills?: RegisteredSkills;
}

/** The prompts folder of a workspace, and what the owner put into use of it. */
export interface RegisteredSkills {
  /** In the main folder, relative to it. */
  readonly folder: string;
  /** The file with the versions in use, absolute: it lies in Drey's own data, in no workspace. */
  readonly records: string;
  /** The file with the packages he agreed to, absolute: skills from GitHub and of the folders he connected. Absent: sent by a Drey that did not say. */
  readonly agreed?: string;
  /** The folders with the skills that running plugins bring, absolute, each with the plugin's name. */
  readonly brought?: readonly { readonly title: string; readonly folder: string }[];
}

/**
 * A workspace with its access lists: what Drey hands over and what its read point reads (`shared/vault-tools`). Nobody
 * else decides by them; Crew has only {@link RegisteredWorkspace} and asks the read point (`ServicePartNotes`).
 */
export interface RuledWorkspace extends RegisteredWorkspace {
  /** req-817: what Pia may read (`pia:` of the workspace file, milestone 732); absent = every folder on request. */
  readonly pia?: PiaAccess;
  /**
   * Review of milestone 896: the workspace file's `pia:` has an entry Drey cannot read (or the
   * frontmatter could not be read) — `pia` then holds only what did read. A crew run of it starts no run.
   */
  readonly piaUnreadable?: true;
  /** The sources and folders that hold text from others (`foreign:` of the workspace file); absent = none. */
  readonly foreign?: readonly string[];
  /** That list could not be read whole: every folder of the workspace counts as marked. */
  readonly foreignUnreadable?: true;
  /**
   * D-262: the workspace file's `deny:` patterns as read (`deny/deny-pattern.ts`); absent = none added. A reader
   * builds its `DenyList` from them, which refuses a malformed entry again and always holds the built-in list.
   */
  readonly deny?: readonly string[];
  /** D-321: the workspace file's `deny:` could not be read whole (`denyUnreadable`) — a crew run of it starts no run. */
  readonly denyUnreadable?: true;
  /** The workspace file on this device, absolute: a reader checks that the lists still say what it says. */
  readonly definitionFile?: string;
  /** Set by that check, never sent: why the workspace is closed to every reader, and what helps. */
  readonly listsProblem?: string;
  /**
   * Set by that check, never sent: `pia` is what Drey read and sent last, and the file, as far as it can be read now,
   * holds no *Private* folder beyond it. Without it `piaUnreadable` means that a *Private* folder may be missing in `pia`.
   */
  readonly marksLastSent?: true;
}

/** The one entry a program hands out when the list of workspaces on the device could not be read: every folder it knows, closed. */
export function unreadWorkspaces(vaults: readonly { readonly id: string; readonly name: string; readonly path: string }[]): readonly RuledWorkspace[] {
  const sources = vaults.map(({ id, name, path }): RegisteredSource => ({ name, kind: 'folder', path, vaultId: id, exists: true }));
  return [{ id: UNREAD_ID, name: '', color: '', icon: '', purpose: '', active: true, sources, piaUnreadable: true, denyUnreadable: true }];
}

/** No workspace id: those are lowercase letters, digits and dashes. */
const UNREAD_ID = '?';

/** Whether this is that entry: what lies outside its folders cannot be judged either. */
export const workspacesUnread = (workspaces: readonly unknown[]): boolean => workspaces.some((workspace) => (workspace as { readonly id?: unknown } | null)?.id === UNREAD_ID);

const KINDS: readonly SourceKind[] = ['main', 'repository', 'folder', 'reference'];

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function innerOf(raw: unknown): { inner?: Readonly<Record<string, string>> } {
  const places = Object.entries((raw ?? {}) as Record<string, unknown>).filter((entry): entry is [string, string] => text(entry[1]) !== '');
  return places.length === 0 ? {} : { inner: Object.fromEntries(places) };
}

function sourceOf(raw: unknown): RegisteredSource | null {
  const item = (raw ?? {}) as Record<string, unknown>;
  const kind = item['kind'] as SourceKind;
  if (text(item['name']) === '' || text(item['path']) === '' || !KINDS.includes(kind)) {
    return null;
  }
  return {
    name: text(item['name']),
    kind,
    path: text(item['path']),
    vaultId: text(item['vaultId']),
    ...(text(item['vaultName']) !== '' ? { vaultName: text(item['vaultName']) } : {}),
    exists: item['exists'] !== false,
    ...(text(item['real']) !== '' ? { real: text(item['real']) } : {}),
    ...innerOf(item['inner']),
    ...(text(item['url']) !== '' ? { url: text(item['url']) } : {}),
    ...(text(item['branch']) !== '' ? { branch: text(item['branch']) } : {}),
  };
}

/** req-817: the `pia:` the key carries, read as the definition reads it (closed: a malformed right asks for everything). */
function languageOf(raw: unknown): { language?: ProjectLanguage } {
  const language = projectLanguageOf(raw);
  return language === null ? {} : { language };
}

/** D-262: the `deny:` entries the key carries, text only; `DenyList` judges each one again. */
function denyOf(raw: unknown): { deny?: readonly string[] } {
  const entries = Array.isArray(raw) ? raw.filter((entry): entry is string => typeof entry === 'string' && entry !== '') : [];
  return entries.length === 0 ? {} : { deny: entries };
}

function piaOf(raw: unknown): { pia?: PiaAccess } {
  return readPiaAccess(raw, []);
}

/** The marks the key carries; an entry that does not read marks everything, as in the file. */
function foreignOf(item: Readonly<Record<string, unknown>>): Pick<RuledWorkspace, 'foreign' | 'foreignUnreadable'> {
  const problems: string[] = [];
  const read = readForeign(item['foreign'], problems);
  return { ...read, ...(item['foreignUnreadable'] === true || problems.length > 0 ? { foreignUnreadable: true as const } : {}) };
}

const notesOf = (raw: unknown): { notes?: 'only' | 'also' } => (raw === 'only' || raw === 'also' ? { notes: raw } : {});

function docsOf(raw: unknown): { docs?: WorkspaceDocs } {
  const item = (raw ?? {}) as Record<string, unknown>;
  return text(item['source']) !== '' && text(item['folder']) !== '' ? { docs: { source: text(item['source']), folder: text(item['folder']) } } : {};
}

/** D-350: why a reader that judges by the access lists has none (the key was never sent, or holds no list). */
export const ACCESS_LISTS_NOT_SENT = "the workspaces' access lists have not reached Drey Service (Drey has not sent them since the service's config was made, or they do not read)";

/**
 * D-350 (owner, 2026-12-22: missing or unreadable means locked; milestone 896, ruling 1): the key's value for a
 * reader that judges by the access lists. A key that was never sent (absent) or holds no list rejects: no list is
 * not "no folder closed". An empty list Drey sent is "no workspaces". Display readers keep
 * {@link parseRegisteredWorkspaces}.
 */
export function ruledWorkspacesOrFail(raw: unknown): RuledWorkspace[] {
  const read = readableRuledWorkspaces(raw);
  if (read === null) {
    throw new Error(ACCESS_LISTS_NOT_SENT);
  }
  return read;
}

/**
 * D-350: the key's value when the whole of it reads, else null: no list, or one entry (or a folder of one, by its
 * path) that the parser would leave out. A dropped entry's folders would lose their rules while the rest read as
 * complete, so one that does not read locks the whole list.
 */
function readableRuledWorkspaces(raw: unknown): RuledWorkspace[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const parsed = parseRuledWorkspaces(raw);
  const sourcesWithPath = (entry: unknown): number => {
    const sources = ((entry ?? {}) as Record<string, unknown>)['sources'];
    return Array.isArray(sources) ? sources.filter((s) => text(((s ?? {}) as Record<string, unknown>)['path']) !== '').length : 0;
  };
  const whole = parsed.length === raw.length && parsed.every((workspace, i) => workspace.sources.length >= sourcesWithPath(raw[i]));
  return whole ? parsed : null;
}

/** The key's value as it was stored; anything malformed is left out. An empty list means "no workspaces yet", and so does an absent key: never judge access by it. */
function parseRuledWorkspaces(raw: unknown): RuledWorkspace[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry: unknown): RuledWorkspace[] => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const sources = Array.isArray(item['sources']) ? item['sources'].map(sourceOf).filter((s): s is RegisteredSource => s !== null) : [];
    if (text(item['id']) === '' || sources[0]?.kind !== 'main') {
      return [];
    }
    return [
      {
        id: text(item['id']),
        name: text(item['name']) || text(item['id']),
        color: text(item['color']),
        icon: text(item['icon']),
        ...(text(item['ticketStore']) !== '' ? { ticketStore: text(item['ticketStore']) } : {}),
        purpose: text(item['purpose']),
        active: item['active'] === true,
        ...docsOf(item['docs']),
        ...(text(item['chats']) !== '' ? { chats: text(item['chats']) } : {}),
        ...piaOf(item['pia']),
        ...(item['piaUnreadable'] === true ? { piaUnreadable: true as const } : {}),
        ...foreignOf(item),
        ...denyOf(item['deny']),
        ...(item['denyUnreadable'] === true ? { denyUnreadable: true as const } : {}),
        ...(text(item['definitionFile']) !== '' ? { definitionFile: text(item['definitionFile']) } : {}),
        ...languageOf(item['language']),
        ...notesOf(item['notes']),
        ...skillsOf(item['skills']),
        sources,
      },
    ];
  });
}

function skillsOf(raw: unknown): Pick<RegisteredWorkspace, 'skills'> {
  const { folder, records, agreed, brought } = (raw ?? {}) as Record<string, unknown>;
  if (text(folder) === '' || text(records) === '') {
    return {};
  }
  const folders = (Array.isArray(brought) ? brought : []).map((one: unknown) => (one ?? {}) as Record<string, unknown>).flatMap((one) => (text(one['folder']) === '' ? [] : [{ title: text(one['title']), folder: text(one['folder']) }]));
  return { skills: { folder: text(folder), records: text(records), ...(text(agreed) === '' ? {} : { agreed: text(agreed) }), ...(folders.length === 0 ? {} : { brought: folders }) } };
}

/** A workspace without its access lists. */
function unruled({ pia: _pia, piaUnreadable: _marks, foreign: _foreign, foreignUnreadable: _others, deny: _deny, denyUnreadable: _never, definitionFile: _file, listsProblem: _problem, marksLastSent: _last, ...workspace }: RuledWorkspace): RegisteredWorkspace {
  return workspace;
}

/** The workspaces the key holds, for a reader that wants their names and folders: what is malformed is left out, an absent key is "none yet". */
export function parseRegisteredWorkspaces(raw: unknown): RegisteredWorkspace[] {
  return parseRuledWorkspaces(raw).map(unruled);
}

/** The same for a reader to whom "none" and "not known" differ: null when the key does not read whole. */
export function readableRegisteredWorkspaces(raw: unknown): RegisteredWorkspace[] | null {
  return readableRuledWorkspaces(raw)?.map(unruled) ?? null;
}

/** The same, rejecting with {@link ACCESS_LISTS_NOT_SENT}. */
export function registeredWorkspacesOrFail(raw: unknown): RegisteredWorkspace[] {
  return ruledWorkspacesOrFail(raw).map(unruled);
}
