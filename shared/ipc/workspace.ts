/**
 * IPC contract, workspace part (ADR-0116, req-494) (`shared/ipc-api.ts` is
 * the barrel): the workspaces this device knows, the active one, creating
 * and editing a workspace's definition, its sources, and switching. Plain
 * vaults are never converted: the first workspace is made with New workspace…. The definition's format itself is
 * `packages/workspace`; this is what the renderer sees of it.
 */
import type { VaultSourceKind } from './vault';
import type { PiaAccess, PiaChange } from '../../packages/workspace/src/pia-access';
import type { ForeignChange } from '../../packages/workspace/src/foreign-marks';
import type { ProjectLanguage } from '../../packages/workspace/src/language';

/** A clone of a repository source in flight or failed (req-508b). */
export interface WorkspaceCloneState {
  readonly state: 'cloning' | 'failed';
  /** 0–100 while cloning. */
  readonly percent: number;
  /** Git's own last line when it failed. */
  readonly error?: string;
}

/** What a remote check (`git ls-remote`) found: ok, or git's last line. */
export type WorkspaceRemoteCheck = { readonly ok: true } | { readonly ok: false; readonly detail: string };

/** One source of a workspace, resolved on this device. */
export interface WorkspaceSourceView {
  /** Unique in the workspace; the main folder's is the workspace's name. */
  readonly name: string;
  readonly kind: VaultSourceKind;
  /** The absolute folder on this device: its own path here, else the definition's hint, else `<main>/<name>`. */
  readonly path: string;
  /** Where `path` really lies, when a link or another spelling leads there; and, by a rule's folder in it, where that one does (`PlacedSource`). */
  readonly real?: string;
  readonly inner?: Readonly<Record<string, string>>;
  /** The folder's *Read only* switch is on (req-703): its kind is `reference`. */
  readonly readOnly?: true;
  /** Drey saw a Git repository here, or a URL to clone one from (req-703). */
  readonly git?: true;
  /** The definition's relative layout hint, '' when it has none (a definition holds no absolute path, req-508). */
  readonly written: string;
  readonly exists: boolean;
  /** True when this device keeps its own path for the source (a clone, an added or located folder). */
  readonly located: boolean;
  /** The vault id this folder carries on this device; what Files, tabs and tools use. */
  readonly vaultId: string;
  readonly url?: string;
  /**
   * A repository's integration branch (req-645): every ticket branch is cut from it and the sign-off
   * merges into it. The definition's `branch:`, else the branch the repository's HEAD names.
   */
  readonly branch?: string;
  /** A repository on this device with no commit yet (the clone of an empty remote, req-645): Files offers *Make first commit*. */
  readonly unborn?: true;
  /** Set while this repository is being cloned, or after its clone failed. */
  readonly clone?: WorkspaceCloneState;
  /**
   * A Git repository on this device that has no remote yet (req-644b): the branch it is on.
   * Settings offers *Add remote…* on its row. Absent for a repository with a remote or a URL.
   */
  readonly localGit?: { readonly branch: string };
}

/** *Add remote…*'s answer (and the Branch field's and *Make first commit*'s, req-645): the new state, or git's own last line. */
export type WorkspaceAddRemoteResult = { readonly ok: true; readonly state: WorkspaceState } | { readonly ok: false; readonly detail: string };

/** One repository the New workspace dialog clones (req-644b): its URL and its folder inside the workspace folder. */
export interface NewWorkspaceClone {
  readonly url: string;
  /** The folder's name inside the workspace folder, and the repository's name in the workspace. */
  readonly folder: string;
  /** The branch to clone and work on (req-645); absent = the remote's default, taken from the clone's HEAD. */
  readonly branch?: string;
}

/** One workspace as the switcher, Files and Settings show it. */
export interface WorkspaceView {
  readonly id: string;
  readonly name: string;
  /** `#rrggbb`, or '' for the default. */
  readonly color: string;
  /** One emoji, or '' (the coloured initial is drawn). */
  readonly icon: string;
  readonly mainFolder: string;
  /** Where the definition is kept: `main` or a repository's name (req-508). */
  readonly definitionIn: string;
  /** The definition file's absolute path on this device. */
  readonly definitionFile: string;
  /** The workspace's own ticket store, `<main folder>/.drey/tickets` (req-508c). */
  readonly ticketStore: string;
  readonly active: boolean;
  /** Its main folder is the notes folder: `only` = it is no project, `also` = it is one too (ADR-0149). */
  readonly notes?: 'only' | 'also';
  /** False while the main folder is not on this device (unmounted drive). */
  readonly exists: boolean;
  readonly purpose: string;
  /** Main folder first, then repositories, then reference folders, as the file lists them. */
  readonly sources: readonly WorkspaceSourceView[];
  readonly docs?: { readonly source: string; readonly folder: string };
  /** The chats folder inside the main folder (`chats:`, req-599), normalized; absent = `chats`. */
  readonly chats?: string;
  /**
   * The note folders the definition names (req-600: `daily:`, `templates:`, `prompts:`),
   * normalized; a key left out falls back to this device's setting.
   */
  readonly noteFolders: { readonly daily?: string; readonly templates?: string; readonly prompts?: string };
  /** What the repository tools never read besides the built-in list (`deny:`, req-676); absent from an older main process. */
  readonly deny?: readonly string[];
  /**
   * What Pia may read (`pia:`, req-814): the default and the rules, as the file holds them — every folder
   * on request when it has no `pia:`. Absent from an older main process, which means the same.
   */
  readonly pia?: PiaAccess;
  /** The keys of folder rules whose folder is not there: renamed outside Drey or removed. Each still closes its path. */
  readonly piaMissing?: readonly string[];
  /** The sources and folders that hold text from others (`foreign:`), as the file holds them (ADR-0152). */
  readonly foreign?: readonly string[];
  /** Those of them whose folder is not there. */
  readonly foreignMissing?: readonly string[];
  /** req-934: the project language (`language:`); absent = English (or an older main process). */
  readonly language?: ProjectLanguage;
  /** What was wrong with the definition file, one sentence each. */
  readonly problems: readonly string[];
}

/** Everything the renderer needs in one read. */
export interface WorkspaceState {
  /** True once this device works in workspaces; false while it still has plain vaults. */
  readonly enabled: boolean;
  /** The projects; a notes folder that is none is not among them. */
  readonly workspaces: readonly WorkspaceView[];
  /** The workspace whose main folder is the notes folder; absent = none chosen. */
  readonly notes?: WorkspaceView;
  readonly activeId: string | null;
  /** Where *New workspace…* makes the main folder (`%USERPROFILE%/Drey` unless changed). */
  readonly newWorkspacesIn: string;
  /** This device has a list of workspaces and it cannot be read: the vaults are open to the owner and closed to every model. */
  readonly listUnread?: true;
  /**
   * This device's note folders (req-602): what a workspace reads for a key its definition
   * leaves out. Absent from an older main process.
   */
  readonly deviceNoteFolders?: DeviceNoteFolders;
}

/** The device's daily, templates and prompts folders, before a workspace's keys are laid over them (req-602). */
export interface DeviceNoteFolders {
  readonly daily: string;
  readonly templates: string;
  readonly prompts: string;
}

/** The New workspace… dialog's request. */
export interface NewWorkspaceRequest {
  readonly name: string;
  /** Absent: the next unused of the offered colours. */
  readonly color?: string;
  readonly icon?: string;
  /** The definition's body (*About*). */
  readonly purpose?: string;
  /**
   * The Location (req-535): absent, `<New workspaces in>/<Name>`. A new folder must be missing
   * or empty and is created; with `existingFolder` it must exist and is taken as it is.
   */
  readonly mainFolder?: string;
  /** Use existing folder…: nothing is created or cloned; the folder becomes the main folder. */
  readonly existingFolder?: boolean;
  /** One Git URL: the repository joins the workspace and is cloned (`cloneFolderOf`, req-508b). Ignored with `existingFolder`. */
  readonly url?: string;
  /** Further URLs from Clone from URL…, cloned the same way. */
  readonly urls?: readonly string[];
  /** The dialog's clone rows (req-644b): each cloned into `<main folder>/<folder>`. */
  readonly clones?: readonly NewWorkspaceClone[];
  /**
   * Folders to make and `git init` before the workspace is registered (req-644b): names inside the main folder.
   * No dialog offers it any more (req-703) — a test and automation seam only.
   */
  readonly newRepositories?: readonly string[];
  /** Writable folders already on this device (*Add folder…*, req-703). */
  readonly folders: readonly string[];
  /** The Branch field of a folder that is a Git repository (req-645), by its folder; absent = the branch its HEAD names. */
  readonly folderBranches?: Readonly<Record<string, string>>;
  /** Folders already on this device with *Read only* on. */
  readonly readOnlyFolders: readonly string[];
  /** Ids the new workspace must not get: the window still keeps tabs and a layout of a removed workspace under them. */
  readonly usedIds?: readonly string[];
}

/** Creating fails softly: the folder already holds a workspace (open it instead), or a plain error. */
export type NewWorkspaceResult =
  | { readonly ok: true; readonly id: string }
  | { readonly ok: false; readonly error: string; readonly existing?: { readonly id: string; readonly name: string } };

/** What the New workspace dialog needs to know of a Location (req-535). */
export interface WorkspaceFolderInfo {
  readonly exists: boolean;
  /** Missing counts as empty. */
  readonly empty: boolean;
  /** The folder is a git working tree (`.git` inside). */
  readonly repository: boolean;
  /** The workspace its `.drey/workspace.md` defines, when it holds one. */
  readonly workspace?: { readonly name: string; readonly icon: string; readonly purpose: string };
}

/** What Settings may change of a workspace's own fields. */
export interface WorkspacePatch {
  readonly name?: string;
  readonly color?: string;
  readonly icon?: string;
  readonly purpose?: string;
  /** The crew's document folder inside the main folder (`docs: main:<folder>`); '' removes it. */
  readonly docsFolder?: string;
  /** Where chat notes go inside the main folder (`chats: <folder>`, req-599); '' resets to `chats`. */
  readonly chatsFolder?: string;
  /** The note folders inside the main folder (req-600); '' removes the key (back to the device's setting). */
  readonly dailyFolder?: string;
  readonly templatesFolder?: string;
  readonly promptsFolder?: string;
  /** The deny list's added patterns (`deny:`, req-676), one per entry; blank entries are dropped, an empty list removes the key. */
  readonly deny?: readonly string[];
  /**
   * One change of what Pia may read (`pia:`, req-814). The call fails, writing nothing, while the
   * lists in the file cannot be read whole.
   */
  readonly piaChange?: PiaChange;
  /** One folder marked as holding text from others, or not any more (`foreign:`); refused like {@link piaChange}. */
  readonly foreignChange?: ForeignChange;
  /** req-934: the project language; '' (and the language a missing key means) removes the key. */
  readonly language?: ProjectLanguage | '';
}

export interface WorkspaceIpc {
  getWorkspaces(): Promise<WorkspaceState>;
  /** Writes `.drey/workspace.md` into the main folder and registers it; does not switch. */
  createWorkspace(request: NewWorkspaceRequest): Promise<NewWorkspaceResult>;
  /** Registers a folder that already holds a `.drey/workspace.md`. */
  openWorkspaceFolder(mainFolder: string): Promise<NewWorkspaceResult>;
  updateWorkspace(id: string, patch: WorkspacePatch): Promise<WorkspaceState>;
  /** Adds a repository or a reference folder (`folder` absent: a folder picker). */
  addWorkspaceSource(id: string, folder?: string, readOnly?: boolean): Promise<WorkspaceState>;
  /** The folder's *Read only* switch (req-703). */
  setWorkspaceSourceReadOnly(id: string, name: string, readOnly: boolean): Promise<WorkspaceState>;
  removeWorkspaceSource(id: string, name: string): Promise<WorkspaceState>;
  /** Picks the folder a missing source has on this device; kept per device only. A folder that moved keeps its vault id. */
  locateWorkspaceSource(id: string, vaultId: string): Promise<WorkspaceState>;
  /** Makes `id` active; the renderer reloads afterwards. */
  switchWorkspace(id: string): Promise<void>;
  /** Removes a workspace from this device's list; never touches a folder. */
  forgetWorkspace(id: string): Promise<WorkspaceState>;
  /** A native folder picker; null when cancelled. */
  pickWorkspaceFolder(title: string): Promise<string | null>;
  /** Whether a Location exists, is empty, is a repository, holds a workspace (req-535). */
  inspectWorkspaceFolder(folder: string): Promise<WorkspaceFolderInfo>;
  /** Opens `.drey/workspace.md` in the system's editor. */
  openWorkspaceDefinition(id: string): Promise<void>;
  /** Moves the definition into the main folder (`main`) or one of the workspace's repositories. */
  setWorkspaceDefinitionIn(id: string, where: string): Promise<WorkspaceState>;
  /** Changes where new workspaces are made on this device. */
  setNewWorkspacesIn(folder: string): Promise<WorkspaceState>;
  /** The notes folder that stands beside every project; null = none. Rejects with a sentence when the folder cannot be it. */
  setNotesFolder(folder: string | null): Promise<WorkspaceState>;
  /** `git ls-remote` on a URL: seconds, before anything is made (a new call cancels the last). */
  checkWorkspaceRemote(url: string): Promise<WorkspaceRemoteCheck>;
  cancelWorkspaceRemoteCheck(): Promise<void>;
  /** Clone from URL…: the repository joins the workspace and is cloned into its main folder. */
  addWorkspaceClone(id: string, url: string): Promise<WorkspaceState>;
  /**
   * *Add remote…* on a repository without one (req-644b): `git ls-remote` on the URL, then
   * `git remote add origin <url>`; the URL is written to the definition. The first push sets
   * the upstream (`push -u`, the Git panel).
   */
  addWorkspaceRemote(id: string, name: string, url: string): Promise<WorkspaceAddRemoteResult>;
  /**
   * The Branch field's choices (req-645): a repository folder's local and remote branches (remote
   * names without their remote), the current one first even while it has no commit; a URL's
   * branches from `git ls-remote --heads`. Empty when git cannot read them.
   */
  listWorkspaceBranches(folderOrUrl: string): Promise<readonly string[]>;
  /**
   * The Branch field (req-645): writes `branch:` of a repository into the definition. A branch that
   * exists only on the remote first gets its local tracking branch (`git branch --track`).
   */
  setWorkspaceBranch(id: string, name: string, branch: string): Promise<WorkspaceAddRemoteResult>;
  /** *Make first commit* (req-645) on a repository with none: `git add -A`, then a commit (empty when nothing is there). */
  makeWorkspaceFirstCommit(id: string, name: string): Promise<WorkspaceAddRemoteResult>;
  /** Clones one repository that is not on this device (its row's Clone, or Retry). */
  cloneWorkspaceSource(id: string, name: string): Promise<WorkspaceState>;
  /** Clone all: every repository with a URL that is not on this device. */
  cloneMissingWorkspaceSources(id: string): Promise<WorkspaceState>;
  cancelWorkspaceClone(id: string, name: string): Promise<void>;
  /** The workspaces changed outside a call (a clone's progress or end). */
  onWorkspaceChanged(listener: (state: WorkspaceState) => void): () => void;
  /** He pressed a workspace in a chat; the window opens it, as its switcher does. */
  onOpenWorkspace(listener: (id: string) => void): () => void;
}
