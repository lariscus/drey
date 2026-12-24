/**
 * The workspace (ADR-0116, req-494): what Drey opens — one main folder plus
 * repositories and reference folders, defined in `.drey/workspace.md` in the
 * main folder. Pure types and constants; the core writes, the crew reads,
 * both through this package (the contract the planned repo split cuts along).
 */
import type { PiaAccess } from './pia-access';
import type { ProjectLanguage } from './language';

export const WORKSPACE_FILE = '.drey/workspace.md';

/** The workspace's own ticket store (a dricket store, its own git repository), relative to the main folder (req-508c). */
export const WORKSPACE_TICKETS_DIR = '.drey/tickets';

/** A workspace id: lowercase letters, digits and dashes (the project id pattern). */
export const WORKSPACE_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/**
 * What a source is (ADR-0116, req-703): the main folder, or a folder of the workspace. The
 * definition holds no kind for a folder — Drey derives it from the disk and the folder's *Read only* switch:
 * `repository` = a writable Git working tree (the crew builds in it), `folder` = a writable folder that is
 * not one, `reference` = a read-only folder (Git or not). Nobody picks it.
 */
export type SourceKind = 'main' | 'repository' | 'folder' | 'reference';

/**
 * A folder of the workspace (req-703). Portable: a folder with a `url` is cloned where it is missing; `path`
 * is an optional layout hint relative to the main folder. Where it is on a device is that device's (the
 * registry's `paths`); with neither, it is cloned into `<main folder>/<name>`. Whether it is a Git repository
 * is never stored — Drey sees it on disk. `readOnly` is the folder's switch: nothing is written into it.
 */
export interface WorkspaceFolder {
  /** Unique in the workspace; what a ticket's `repo:` names when the folder is a repository. */
  readonly name: string;
  /** As written: relative to the main folder (an absolute one is read, never written). */
  readonly path?: string;
  readonly url?: string;
  readonly branch?: string;
  readonly readOnly?: true;
}

/** Where the crew writes documents (ADR-0104): `main` or a repository name, and a folder inside it. */
export interface WorkspaceDocs {
  readonly source: string;
  readonly folder: string;
}

/** One workspace definition, as read from its file. */
export interface WorkspaceDefinition {
  readonly id: string;
  readonly name: string;
  /** `#rrggbb`; '' = none set (a client draws its default). */
  readonly color: string;
  /** One emoji; '' = none (the switcher draws the coloured initial). */
  readonly icon: string;
  /** Every folder besides the main one, in the file's order (`folders:`; the older `repositories:` / `references:` read into it). */
  readonly folders: readonly WorkspaceFolder[];
  readonly docs?: WorkspaceDocs;
  /** The chats folder inside the main folder (req-599), normalized; absent = `chats`. */
  readonly chats?: string;
  /** The daily notes' root inside the main folder (req-600), normalized; absent = the device's `daily.dir`. */
  readonly daily?: string;
  /** The templates folder inside the main folder (req-600); absent = the device's `templates.dir`. */
  readonly templates?: string;
  /** The prompts folder inside the main folder (req-600); absent = the device's `templates.promptsDir`. */
  readonly prompts?: string;
  /**
   * What the repository tools never read besides the built-in list (req-676, `deny:`): patterns in
   * the syntax of `deny/deny-pattern.ts`, only those that read as one; absent = none added. A
   * workspace only adds — the built-in list always holds (`DenyList`).
   */
  readonly deny?: readonly string[];
  /**
   * What Pia may read (req-814, `pia:`): a default for every folder without a rule, a rule on
   * each source and on single folders inside one; absent = every folder on request.
   */
  readonly pia?: PiaAccess;
  /** The sources and folders that hold text from others (`foreign:`), by their keys (`foreign-marks.ts`); absent = none. */
  readonly foreign?: readonly string[];
  /** req-934: the project language (`language:`); absent = English. */
  readonly language?: ProjectLanguage;
  /** The frontmatter keys this version does not read, each as its source text; the writer puts them back after its own. */
  readonly other?: Readonly<Record<string, string>>;
  /** The body: a few sentences for the crew's brief and the assistant. */
  readonly purpose: string;
}

/** A definition and what was wrong with its file (each a plain sentence). */
export interface ParsedWorkspace {
  readonly definition: WorkspaceDefinition;
  readonly problems: readonly string[];
}

/** The colours the switcher and Settings offer. */
export const WORKSPACE_COLORS: readonly string[] = [
  '#8ecbef',
  '#93c47f',
  '#e8a35e',
  '#c79ce8',
  '#ee8f89',
  '#e3cf6f',
  '#7fd1c2',
  '#b3b7bc',
];
