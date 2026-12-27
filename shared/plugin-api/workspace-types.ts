/** A workspace as `ctx.vault.listWorkspaces` answers it, and the place of the note history: plain data, resolved on this device. */

/** What a folder is to its workspace. */
export type VaultSourceKind = 'main' | 'repository' | 'folder' | 'reference';

/** *Allow*, on no list, *Deny*, *Private*. */
export type WorkspaceReadRule = 'open' | 'ask' | 'none' | 'local';

/** What a companion may read of a workspace. */
export interface WorkspaceReadRules {
  /** What counts for a folder that no rule names. */
  readonly default: WorkspaceReadRule;
  /** By the source's name; `main` is the main folder. */
  readonly sources?: Readonly<Record<string, WorkspaceReadRule>>;
  /** By `<source>/<folder>`. */
  readonly folders?: Readonly<Record<string, WorkspaceReadRule>>;
}

/** One folder of a workspace. */
export interface RegisteredSource {
  /** Unique in the workspace; the main folder has the workspace's name. */
  readonly name: string;
  readonly kind: VaultSourceKind;
  /** Absolute. */
  readonly path: string;
  /** Where `path` really lies, when a link or another spelling leads there; `inner`: the same for a folder a rule names. */
  readonly real?: string;
  readonly inner?: Readonly<Record<string, string>>;
  readonly vaultId: string;
  /** Unique across every workspace; absent = `name`. */
  readonly vaultName?: string;
  readonly exists: boolean;
  readonly url?: string;
  readonly branch?: string;
}

export interface RegisteredWorkspace {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /** One emoji, '' = none. */
  readonly icon: string;
  readonly purpose: string;
  readonly active: boolean;
  /** The folder of the documentation: a source's name and a folder in it. */
  readonly docs?: { readonly source: string; readonly folder: string };
  /** The main folder's folder for chats; absent = `chats`. */
  readonly chats?: string;
  /** Main folder first. */
  readonly sources: readonly RegisteredSource[];
  /** The workspace's own ticket store, absolute. */
  readonly ticketStore?: string;
  /** Absent = every folder is on no list. */
  readonly pia?: WorkspaceReadRules;
  /** An entry of those rules could not be read; `pia` holds only what could. */
  readonly piaUnreadable?: true;
  /** SDK 1.226 (ADR-0152): the sources and folders that hold text from others, by their keys; absent = none. */
  readonly foreign?: readonly string[];
  /** An entry of them could not be read: the whole workspace counts as holding some. */
  readonly foreignUnreadable?: true;
  /** The language of the project's texts; absent = English. */
  readonly language?: 'en' | 'de';
  /** The workspace's own patterns of files nobody reads. */
  readonly deny?: readonly string[];
  readonly denyUnreadable?: true;
  /** The workspace's file, absolute. */
  readonly definitionFile?: string;
  /** SDK 1.223: its main folder is the notes folder, seen beside every project: `only` = nothing but that, so no project; `also` = a project too. */
  readonly notes?: 'only' | 'also';
}

/** Where the versions of notes lie, and how many are kept. */
export interface NoteHistoryPlace {
  readonly root: string;
  readonly enabled: boolean;
  readonly keepDays: number;
  readonly maxPerFile: number;
}

/** SDK 1.266: how a workspace is made whose main folder a plugin prepares (`ctx.vault.onNewWorkspaceFolder`). */
export interface NewWorkspaceOrigin {
  /** *New plugin…* makes it, so Drey wrote the project in it a moment ago. False: whatever lies in the folder may come from somebody else. */
  readonly byNewPlugin: boolean;
}

/** What a plugin does in the main folder of a new workspace. */
export type PrepareWorkspace = (mainFolder: string, origin: NewWorkspaceOrigin) => Promise<void>;
