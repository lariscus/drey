import { dialog, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { NewWorkspaceOrigin, PrepareWorkspace } from '../../shared/plugin-api/workspace-types';
import {
  DEFAULT_CHATS_DIR,
  WORKSPACE_COLORS,
  WORKSPACE_FILE,
  mintWorkspaceId,
  parseWorkspace,
  projectLanguageKeyOf,
  readChatsDir,
  readMainFolderPath,
  PIA_ACCESS_INITIAL,
  serializeWorkspace,
  writeSourcePath,
  applyForeignChange,
  applyPiaChange,
  foreignUnreadable,
  marksOf,
  marksOfSource,
  applyMarkChanges,
  PIA_MAIN_SOURCE,
  piaWithSource,
  piaWithoutSource,
  relativeInside,
  piaChangeOutdated,
  piaUnreadable,
  type PiaAccess,
  type PiaChange,
  type ProjectLanguage,
  type WorkspaceDefinition,
} from '../../packages/workspace/src/index';
import type {
  DeviceNoteFolders,
  NewWorkspaceRequest,
  NewWorkspaceResult,
  WorkspaceAddRemoteResult,
  WorkspaceFolderInfo,
  WorkspacePatch,
  WorkspaceSourceView,
  WorkspaceState,
  WorkspaceView,
} from '../../shared/ipc/workspace';
import { openFile } from '../../shared/node/open-file';
import type { DailyNotePlace, DailyNotesHome } from '../daily-note';
import { cloneFolderOf, workspaceFolderName } from '../../shared/workspace-location';
import { refocusRenderer } from '../focus';
import { assertUtf8FileSync } from '../other-encoding';
import { atomicWriteFileSync } from '../safe-file';
import { unreadWorkspaceList, type UnreadableFile } from '../unreadable-files';
import { lineEndingOf } from '../../shared/line-endings';
import { WorkspaceClones, type CloneDone } from './workspace-clones';
import { WorkspaceGit, repositoryNameOf, sameRepositoryUrl, type GitOutcome, type GitRun } from './workspace-git';
import type { MarkChange } from '../../packages/workspace/src/pia-places';
import type { VaultManager } from '../vault-manager';
import { definitionFileOf, readCatalog, readEntry, sourceFolder, type CatalogRead } from './workspace-catalog';
import { closingOrMarksUnreadable, definitionNow, keepUnreadable, listsUnreadable, marksUnreadable, readDefinitionText } from './definition-guard';
import { gitHead } from './local-git-state';
import { dayNoteElsewhere, notesHomeOf } from './day-notes';
import { AccessMarks, allMarks, type MarksHost } from './access-marks';
import { remembering } from './last-read';
import { asProject, notesFolderRefusal, projectsOf, readOnlyRefusal, withNotes, withoutNotes, withoutProject } from './notes-folder';
import { askWhichFolder, othernessOf, refusalOf, sayNotMain, sayRefused, type KnownNotes, type Otherness } from './located-folder';
import { configAfterMove, sourceAt, tripsBeside, type FolderTrip } from './moved-folders';
import { planRelocation, type AlsoChanged, type ListsAlong } from './relocation';
import { definitionStamp, folderStands, foreignNow, listsNow, missingMarks, placedNow, placedOf, withListsOf } from './access-lists';
import {
  emptyWorkspaceConfig,
  folderKey,
  readWorkspaceConfig,
  workspaceConfigPath,
  withPlainIds,
  writeWorkspaceConfig,
  type WorkspaceConfigFile,
  type WorkspaceDeviceEntry,
} from './workspace-config-file';
import type { VaultRegistration } from '../../shared/ipc-api';

/** How often the list of workspaces is looked at again while it cannot be read. */
export const UNREAD_RETRY_MS = 5_000;

/** The active workspace's `daily:` / `templates:` / `prompts:` (req-600); null without a workspace. */
export type NoteFoldersOfActive = WorkspaceView['noteFolders'] | null;

/**
 * The workspaces this device knows (ADR-0116, req-494; later change req-508): the core owns
 * them. Reads each workspace's `.drey/workspace.md` (in its main folder or in one of its
 * repositories) through `packages/workspace`, keeps everything per device — the main folder,
 * the definition's place, each source's absolute folder — in `workspace-config.json` v2, and
 * hands the vault manager every source of every workspace, the active workspace's in front.
 * Until this device has a v2 `workspace-config.json` it works in plain vaults (ADR-0051); the
 * first *New workspace…* starts the workspaces. Nothing is converted (owner: no migration).
 */
export class WorkspaceManager {
  private config: WorkspaceConfigFile = emptyWorkspaceConfig();
  /** The config in memory is ahead of its file, which could not be written. */
  private unsaved = false;
  private catalog: CatalogRead | null = null;
  private readonly clones: WorkspaceClones;
  /** Each definition file as it stood when it was read last ({@link refresh}). */
  private stamps: ReadonlyMap<string, string> = new Map();
  private pendingCheck: GitRun | null = null;
  /** Clones whose repository may bring a shared definition to adopt (the dialog's URL). */
  private readonly adoptOnClone = new Set<string>();
  private readonly listeners: ((sourcesChanged: boolean) => void)[] = [];
  private noteFoldersSink: ((folders: NoteFoldersOfActive) => void) | null = null;
  private deviceFolders: (() => DeviceNoteFolders) | null = null;

  constructor(
    private readonly vaults: VaultManager,
    private readonly configFile: string = workspaceConfigPath(),
    private readonly gitRunner: WorkspaceGit = new WorkspaceGit(() => Promise.resolve('git')),
  ) {
    vaults.useFolderMarks(allMarks([new AccessMarks(this.marksHost()), new AccessMarks(this.foreignHost())]));
    this.clones = new WorkspaceClones(
      gitRunner,
      () => this.emit(false),
      (done) => this.cloneFinished(done),
    );
  }

  /** Called on every change made outside an IPC call (a clone's progress and end); `true` when folders appeared. */
  onChange(listener: (sourcesChanged: boolean) => void): void {
    this.listeners.push(listener);
  }

  /**
   * Hands the active workspace's note folders (req-600) to `sink` now and after every reload:
   * the app config overlays them on the device's settings. `null` = no workspace on this device.
   */
  useNoteFolders(sink: (folders: NoteFoldersOfActive) => void): void {
    this.noteFoldersSink = sink;
    sink(this.activeNoteFolders());
  }

  /** Where `state()` reads this device's own note folders (req-602): what a workspace without the key shows. */
  useDeviceNoteFolders(read: () => DeviceNoteFolders): void {
    this.deviceFolders = read;
  }

  private knownNotes: KnownNotes = () => Promise.resolve([]);

  /** Where the notes of a folder that is gone are known from (the note history). */
  useKnownNotes(read: KnownNotes): void {
    this.knownNotes = read;
  }

  private readonly preparations = new Set<PrepareWorkspace>();

  /** Has `prepare` run in the main folder of every new workspace, before its definition is written; a rejection is the answer of `create`. */
  prepareWith(prepare: PrepareWorkspace): () => void {
    this.preparations.add(prepare);
    return () => void this.preparations.delete(prepare);
  }

  /** The first preparation's refusal, or null when the folder is ready. */
  private async prepared(mainFolder: string, origin: NewWorkspaceOrigin): Promise<string | null> {
    try {
      for (const prepare of this.preparations) {
        await prepare(mainFolder, origin);
      }
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  /** The list of workspaces is there and cannot be read: every folder is closed to models, and nothing replaces the file. */
  loadProblem: UnreadableFile | null = null;
  private lookAgain: NodeJS.Timeout | undefined;

  /** Loads and applies the workspaces when this device has them; a no-op on plain vaults. */
  start(): void {
    const stored = readWorkspaceConfig(this.configFile);
    if (stored.kind === 'ok') {
      this.config = stored.config;
      this.reload();
    } else if (stored.kind === 'unread') {
      this.loadProblem = { filePath: this.configFile, backupPath: null, leftInPlace: true, reason: stored.reason };
      unreadWorkspaceList.add(this.loadProblem);
      this.vaults.closeUnread();
      this.lookAgainLater();
    }
  }

  private lookAgainLater(): void {
    this.lookAgain = setTimeout(() => {
      this.refresh();
      if (this.loadProblem !== null) {
        this.lookAgainLater();
      }
    }, UNREAD_RETRY_MS);
    this.lookAgain.unref?.();
  }

  /** A list repaired since counts from here on. A file that is gone is no answer: an editor that saves takes it away for a moment. */
  private readListAgain(): void {
    const stored = readWorkspaceConfig(this.configFile, (file) => fs.readFileSync(file, 'utf8'));
    if (stored.kind !== 'ok') {
      return;
    }
    clearTimeout(this.lookAgain);
    this.loadProblem = null;
    this.config = stored.config;
    this.reload();
    this.tellSoon();
  }

  /** The listeners read the state again: told after whoever asked has its answer. */
  private tellSoon(): void {
    void Promise.resolve().then(() => this.emit(true));
  }

  isEnabled(): boolean {
    return this.catalog !== null;
  }

  state(): WorkspaceState {
    this.refresh();
    const views = (this.catalog?.views ?? []).map((view) => ({
      ...view,
      piaMissing: missingMarks(view),
      ...(view.foreign === undefined ? {} : { foreignMissing: missingMarks(view, marksOf(view.foreign)) }),
      sources: view.sources.map((source) => {
        const clone = this.clones.stateOf(view.id, source.name);
        return clone === undefined ? source : { ...source, clone };
      }),
    }));
    const notes = views.find((v) => v.notes !== undefined);
    return {
      enabled: this.isEnabled(),
      workspaces: views.filter((v) => v.notes !== 'only'),
      ...(notes === undefined ? {} : { notes }),
      activeId: views.find((v) => v.active)?.id ?? null,
      newWorkspacesIn: this.config.newWorkspacesIn,
      ...(this.loadProblem === null ? {} : { listUnread: true as const }),
      ...(this.deviceFolders === null ? {} : { deviceNoteFolders: this.deviceFolders() }),
    };
  }

  /** The main folder a new workspace of this name gets: `<New workspaces in>/<Name>`, `<Name> 2` … while taken. */
  defaultMainFolder(name: string): string {
    const base = workspaceFolderName(name);
    for (let n = 1; ; n++) {
      const candidate = path.join(this.config.newWorkspacesIn, n === 1 ? base : `${base} ${n}`);
      if (!fs.existsSync(candidate) || isEmptyFolder(candidate)) {
        return candidate;
      }
    }
  }

  /** `origin` comes from the caller in main, never with the window's request. */
  async create(request: NewWorkspaceRequest, origin: NewWorkspaceOrigin = { byNewPlugin: false }): Promise<NewWorkspaceResult> {
    if (this.loadProblem !== null) {
      return { ok: false, error: UNREAD_LIST };
    }
    const name = request.name.trim();
    if (name === '') {
      return { ok: false, error: 'A workspace needs a name.' };
    }
    const given = request.mainFolder?.trim() ?? '';
    const mainFolder = given === '' ? this.defaultMainFolder(name) : path.resolve(given);
    const existing = this.existingAt(mainFolder);
    if (existing !== null) {
      return { ok: false, error: `This folder already holds the workspace "${existing.name}".`, existing };
    }
    const useExisting = request.existingFolder === true;
    const views = this.catalog?.views ?? [];
    const refused = locationProblem(mainFolder, useExisting) ?? request.readOnlyFolders.map((folder) => readOnlyRefusal(folder, views)).find((reason) => reason !== null) ?? null;
    if (refused !== null) {
      return { ok: false, error: refused };
    }
    const taken = new Set([...(this.catalog?.views ?? []).map((v) => v.id), ...(request.usedIds ?? [])]);
    const names = new Set([name]);
    const cloned = clonesOf(request, useExisting).map((c) => ({ name: uniqueName(c.folder, names), url: c.url, ...branchField(c.branch) }));
    const own = useExisting && isRepository(mainFolder) ? [{ ...ownRepository(mainFolder, names), ...branchField(gitHead(mainFolder)?.branch) }] : [];
    const made = newRepositoriesOf(request, mainFolder, names);
    const blocked = made.find((r) => fs.existsSync(r.folder) && !isEmptyFolder(r.folder));
    if (blocked !== undefined) {
      return { ok: false, error: `The folder ${blocked.name} is not empty.` };
    }
    const writable = uniqueNamed(request.folders, mainFolder, names);
    const readOnly = uniqueNamed(request.readOnlyFolders, mainFolder, names);
    const definition: WorkspaceDefinition = {
      id: mintWorkspaceId(name, taken),
      name,
      icon: request.icon?.trim() ?? '',
      color: request.color ?? this.nextColor(),
      folders: [
        ...own,
        ...cloned,
        ...made.map((s) => ({ name: s.name, path: s.written, branch: 'main' })),
        ...writable.map((s) => ({ name: s.name, path: s.written, ...branchField(request.folderBranches?.[s.given] ?? gitHead(s.folder)?.branch) })),
        ...readOnly.map((s) => ({ name: s.name, path: s.written, readOnly: true as const })),
      ],
      purpose: request.purpose?.trim() ?? '',
    };
    await fs.promises.mkdir(mainFolder, { recursive: true });
    const failed = (await this.initRepositories(made.map((r) => r.folder))) ?? (await this.prepared(mainFolder, origin));
    if (failed !== null) {
      return { ok: false, error: failed };
    }
    const device: WorkspaceDeviceEntry = {
      id: definition.id,
      name,
      mainFolder,
      definitionIn: 'main',
      paths: Object.fromEntries([...made, ...writable, ...readOnly].map((s) => [s.name, s.folder])),
    };
    this.writeDefinition(definitionFileOf(device), definition, '');
    this.register(device);
    cloned.forEach((repo, index) => {
      if (index === 0) {
        this.adoptOnClone.add(cloneKey(definition.id, repo.name));
      }
      void this.clones.start(definition.id, repo.name, repo.url, cloneFolderOf(mainFolder, repo.name), repo.branch);
    });
    return { ok: true, id: definition.id };
  }

  /** What the New workspace dialog shows for a Location (req-535). */
  inspectFolder(folderIn: string): WorkspaceFolderInfo {
    const folder = path.resolve(folderIn);
    const exists = isDirectory(folder);
    const definition = exists ? this.existingAt(folder) : null;
    return {
      exists,
      empty: !exists || isEmptyFolder(folder),
      repository: exists && fs.existsSync(path.join(folder, '.git')),
      ...(definition === null ? {} : { workspace: { name: definition.name, icon: definition.icon, purpose: definition.purpose } }),
    };
  }

  /**
   * Open workspace… (req-508b): a folder that holds `.drey/workspace.md`. A git repository
   * whose definition names it (someone shared the workspace through it) gets a main folder of
   * its own under *New workspaces in* and keeps the definition where it is; any other folder
   * is the workspace's main folder.
   */
  async openFolder(folderIn: string): Promise<NewWorkspaceResult> {
    const folder = path.resolve(folderIn);
    const existing = this.existingAt(folder);
    if (this.loadProblem !== null) {
      return { ok: false, error: UNREAD_LIST };
    }
    if (existing === null) {
      return { ok: false, error: 'This folder holds no workspace yet.' };
    }
    const known = this.catalog?.views.find((v) => v.id === existing.id);
    if (known?.notes === 'only' && folderKey(known.mainFolder) === folderKey(folder)) {
      this.save(asProject(this.config, known.id));
      this.reload();
      return { ok: true, id: known.id };
    }
    if (known !== undefined) {
      const home = path.dirname(path.dirname(known.definitionFile));
      if (!fs.existsSync(home)) {
        try {
          await this.movedOutside({ from: home, to: folder });
        } catch (error) {
          return { ok: false, error: refusalOf(error) };
        }
        return { ok: true, id: known.id };
      }
      return { ok: false, error: `A workspace with the id "${existing.id}" is already on this device.` };
    }
    const repo = fs.existsSync(path.join(folder, '.git')) ? repositoryIn(existing, folder) : null;
    if (repo === null) {
      this.register({ id: existing.id, name: existing.name, mainFolder: folder, definitionIn: 'main', paths: {} });
    } else {
      const mainFolder = this.defaultMainFolder(existing.name);
      fs.mkdirSync(mainFolder, { recursive: true });
      this.register({ id: existing.id, name: existing.name, mainFolder, definitionIn: repo, paths: { [repo]: folder } });
    }
    return { ok: true, id: existing.id };
  }

  /** Checks a URL with `git ls-remote` before anything is made; a second call cancels the first. */
  async checkRemote(url: string): Promise<GitOutcome> {
    this.pendingCheck?.cancel();
    const run = await this.gitRunner.checkRemote(url.trim());
    this.pendingCheck = run;
    const outcome = await run.done;
    if (this.pendingCheck === run) {
      this.pendingCheck = null;
    }
    return outcome;
  }

  cancelCheck(): void {
    this.pendingCheck?.cancel();
    this.pendingCheck = null;
  }

  /** Clone from URL… in Settings: the repository joins the workspace and is cloned into its main folder. */
  addClone(id: string, url: string): WorkspaceState {
    const clean = url.trim();
    if (clean === '') {
      return this.state();
    }
    let added = '';
    const placed = placedOf(this.viewOf(id));
    this.edit(id, (def) => {
      const names = new Set([def.name, ...def.folders.map((f) => f.name)]);
      added = uniqueName(repositoryNameOf(clean), names);
      // Where it lands may lie in a marked folder: the clone keeps that mark as a source of its own.
      const lands = { key: added, path: sourceFolder(this.deviceOf(id), added) };
      return { ...def, folders: [...def.folders, { name: added, url: clean }], ...placedNow(def, (rules) => piaWithSource(rules, placed, lands)) };
    });
    void this.cloneSource(id, added);
    return this.state();
  }

  /**
   * *Add remote…* (req-644b) on a repository without one: the URL is checked with
   * `git ls-remote` first (a failure is the row's outcome line), then `git remote add origin`,
   * and the URL joins the repository's entry in the definition. The upstream is set by the
   * first push (`push -u`), not here.
   */
  async addRemote(id: string, name: string, url: string): Promise<WorkspaceAddRemoteResult> {
    const clean = url.trim();
    const source = this.viewOf(id).sources.find((s) => s.kind === 'repository' && s.name === name);
    if (source === undefined || !source.exists) {
      return { ok: false, detail: `"${name}" is not a repository of this workspace on this device.` };
    }
    const check = await this.checkRemote(clean);
    if (!check.ok) {
      return check;
    }
    const added = await this.gitRunner.addRemote(source.path, clean);
    if (!added.ok) {
      return added;
    }
    this.edit(id, (def) => ({ ...def, folders: def.folders.map((f) => (f.name === name ? { ...f, url: clean } : f)) }));
    return { ok: true, state: this.state() };
  }

  /** The Branch field's choices (req-645): a folder's branches, or a URL's (`ls-remote`); a folder's current branch first. */
  async branches(folderOrUrl: string): Promise<readonly string[]> {
    const target = folderOrUrl.trim();
    if (!isDirectory(target)) {
      return target === '' ? [] : this.gitRunner.remoteBranches(target);
    }
    const current = gitHead(target)?.branch;
    const listed = await this.gitRunner.branches(target);
    return current === undefined ? listed : [current, ...listed.filter((b) => b !== current)];
  }

  /**
   * The Branch field (req-645): the repository's `branch:` in the definition, written as it is chosen.
   * A branch only the remote has gets its local tracking branch first, so the crew has one to cut from
   * and merge into; Drey never makes or renames any other branch.
   */
  async setBranch(id: string, name: string, branch: string): Promise<WorkspaceAddRemoteResult> {
    const clean = branch.trim();
    const source = this.viewOf(id).sources.find((s) => s.kind === 'repository' && s.name === name);
    if (source === undefined || clean === '') {
      return { ok: false, detail: `"${name}" is not a repository of this workspace.` };
    }
    if (source.exists && source.unborn !== true && !(await this.gitRunner.hasLocalBranch(source.path, clean))) {
      const tracked = await this.gitRunner.trackBranch(source.path, clean);
      if (!tracked.ok) {
        return tracked;
      }
    }
    this.edit(id, (def) => ({ ...def, folders: def.folders.map((f) => (f.name === name ? { ...f, branch: clean } : f)) }));
    return { ok: true, state: this.state() };
  }

  /** *Make first commit* (req-645) on a repository of the workspace that has none (the clone of an empty remote). */
  async firstCommit(id: string, name: string): Promise<WorkspaceAddRemoteResult> {
    const source = this.viewOf(id).sources.find((s) => s.kind === 'repository' && s.name === name);
    if (source === undefined || !source.exists) {
      return { ok: false, detail: `"${name}" is not a repository of this workspace on this device.` };
    }
    const made = await this.gitRunner.firstCommit(source.path);
    if (!made.ok) {
      return made;
    }
    this.reload();
    return { ok: true, state: this.state() };
  }

  /** Clones a repository of the workspace that is not on this device yet (its row's Clone, or a retry). */
  cloneSource(id: string, name: string): WorkspaceState {
    const source = this.viewOf(id).sources.find((s) => s.name === name);
    if (source !== undefined && source.url !== undefined && !source.exists) {
      this.clones.clear(id, name);
      void this.clones.start(id, name, source.url, source.path, this.writtenBranch(id, name));
    }
    return this.state();
  }

  /** Clone all: every repository with a URL that is not on this device and not cloning. */
  cloneMissing(id: string): WorkspaceState {
    for (const source of this.viewOf(id).sources) {
      if (source.url !== undefined && !source.exists && !this.clones.isCloning(id, source.name)) {
        this.cloneSource(id, source.name);
      }
    }
    return this.state();
  }

  cancelClone(id: string, name: string): void {
    this.clones.cancel(id, name);
  }

  update(id: string, patch: WorkspacePatch): WorkspaceState {
    this.edit(id, (def) => ({
      ...def,
      ...(patch.name !== undefined && patch.name.trim() !== '' ? { name: patch.name.trim() } : {}),
      ...(patch.color !== undefined ? { color: patch.color } : {}),
      ...(patch.icon !== undefined ? { icon: patch.icon.trim() } : {}),
      ...(patch.purpose !== undefined ? { purpose: patch.purpose } : {}),
      ...docsPatch(def, patch.docsFolder),
      ...chatsPatch(patch.chatsFolder),
      ...noteFolderPatch('daily', patch.dailyFolder),
      ...noteFolderPatch('templates', patch.templatesFolder),
      ...noteFolderPatch('prompts', patch.promptsFolder),
      ...denyPatch(patch.deny),
      ...piaPatch(def, patch.piaChange),
      ...(patch.foreignChange === undefined ? {} : foreignNow(def, marksOf(applyForeignChange(def.foreign, patch.foreignChange)))),
      ...languagePatch(patch.language),
    }), { pia: patch.piaChange !== undefined, foreign: patch.foreignChange !== undefined });
    return this.state();
  }

  /** *Add folder…* (req-703): any folder; Drey sees whether it is a Git repository, and *Read only* is its switch afterwards. */
  async addSource(id: string, folderIn?: string, readOnly = false): Promise<WorkspaceState> {
    const folder = folderIn ?? (await this.pickFolder('Add folder'));
    if (folder === null) {
      return this.state();
    }
    if (readOnly) {
      this.assertNoNotes(folder);
    }
    let added: { name: string; folder: string } | null = null;
    const placed = placedOf(this.viewOf(id));
    this.edit(id, (def, mainFolder) => {
      const names = new Set([def.name, ...def.folders.map((f) => f.name)]);
      const [source] =
        folderKey(folder) === folderKey(mainFolder) && isRepository(mainFolder)
          ? [{ ...ownRepository(mainFolder, names), folder: path.resolve(mainFolder), written: '.' }]
          : uniqueNamed([folder], mainFolder, names);
      added = source;
      return {
        ...def,
        folders: [...def.folders, { name: source.name, path: source.written, ...branchField(gitHead(source.folder)?.branch), ...(readOnly ? { readOnly: true as const } : {}) }],
        // A marked folder that becomes a source of its own keeps its marks.
        ...placedNow(def, (rules) => piaWithSource(rules, placed, { key: source.name, path: source.folder })),
      };
    });
    const source = added as { name: string; folder: string } | null;
    if (source !== null) {
      this.setPath(id, source.name, source.folder);
    }
    return this.state();
  }

  /** Notes are written in the notes folder, so nothing around it becomes read only. */
  private assertNoNotes(folder: string | undefined): void {
    const refused = folder === undefined ? null : readOnlyRefusal(folder, this.catalog?.views ?? []);
    if (refused !== null) {
      throw new Error(refused);
    }
  }

  /** The folder's *Read only* switch (req-703): written into the definition; every write route of the main process then refuses it. */
  setReadOnly(id: string, name: string, readOnly: boolean): WorkspaceState {
    if (readOnly) {
      this.assertNoNotes(this.viewOf(id).sources.find((source) => source.name === name)?.path);
    }
    this.edit(id, (def) => ({
      ...def,
      folders: def.folders.map((f) => {
        if (f.name !== name) {
          return f;
        }
        const { readOnly: _was, ...rest } = f;
        return readOnly ? { ...rest, readOnly: true as const } : rest;
      }),
    }));
    this.reload();
    return this.state();
  }

  /** A folder found elsewhere joins the active workspace (git's *Add to this workspace*). */
  async registerAsRepository(folder: string): Promise<VaultRegistration> {
    const active = this.state().activeId;
    if (active === null) {
      throw new Error('No workspace is open.');
    }
    await this.addSource(active, folder);
    const added = this.vaults.listAllVaults().find((v) => folderKey(v.path) === folderKey(folder));
    if (added === undefined) {
      throw new Error(`${folder} could not be added to the workspace.`);
    }
    return added;
  }

  removeSource(id: string, name: string): WorkspaceState {
    if (this.deviceOf(id).definitionIn === name) {
      this.setDefinitionIn(id, 'main');
    }
    const placed = placedOf(this.viewOf(id));
    const gone = placed.find((source) => source.key === name);
    this.edit(id, (def) => ({
      ...def,
      folders: def.folders.filter((f) => f.name !== name),
      // Its folder may lie in another source: the marks go on there.
      ...(gone === undefined ? {} : placedNow(def, (rules) => piaWithoutSource(rules, placed.filter((source) => source !== gone), gone))),
    }), { pia: true });
    this.clones.cancel(id, name);
    this.clones.clear(id, name);
    const device = this.deviceOf(id);
    const { [name]: _gone, ...paths } = device.paths;
    this.saveDevice({ ...withoutEarlier(device, name), paths });
    this.reload();
    return this.state();
  }

  /**
   * The owner shows where a source lies, named by its vault id. When it is gone from its old place it moved, and keeps
   * its id; so does one he showed at a wrong place before. A known folder, and one that is evidently another, has its
   * own id. Where Drey cannot tell, he is asked.
   */
  async locate(id: string, vaultId: string): Promise<WorkspaceState> {
    const nameOf = (): WorkspaceSourceView | undefined => this.viewOf(id).sources.find((s) => s.vaultId === vaultId);
    const picked = await this.pickFolder(`Locate "${nameOf()?.name ?? ''}"`);
    const source = nameOf();
    if (picked === null || source === undefined) {
      return this.state();
    }
    try {
      await (source.kind === 'main' ? this.locateMain(id, source, path.resolve(picked)) : this.locateSource(id, source, path.resolve(picked)));
    } catch (error) {
      await sayRefused(source.name, error);
    }
    return this.state();
  }

  private async locateSource(id: string, source: WorkspaceSourceView, folder: string): Promise<void> {
    const known = sourceAt(this.catalog?.views ?? [], folder);
    if (known !== null) {
      this.setPath(id, source.name, known);
      return;
    }
    const gone = !fs.existsSync(source.path);
    let open: { readonly trip: FolderTrip; readonly other: Otherness } | null = null;
    for (const origin of await this.originsOf(id, source)) {
      const other = await othernessOf(origin, folder, this.knownNotes);
      const trip: FolderTrip = { from: origin.path, to: folder, ...(fs.existsSync(origin.path) ? { alone: true } : {}) };
      if (other === null) {
        await this.movedOutside(trip, { id, name: source.name });
        return;
      }
      open ??= gone || other.maybeSame ? { trip, other } : null;
    }
    const taken = open === null || (open.other.why === 'unknown' && this.neverHere(id, source)) ? 'another' : await askWhichFolder(source.name, folder, open.other);
    if (taken === 'same') {
      await this.movedOutside(open!.trip, { id, name: source.name });
    } else if (taken === 'another') {
      this.setPath(id, source.name, folder);
    }
  }

  /** Nothing is kept of the source on this device, so nothing can go to a wrong folder. */
  private neverHere(id: string, source: WorkspaceSourceView): boolean {
    const { paths, earlier } = this.deviceOf(id);
    return paths[source.name] === undefined && earlier?.[source.name] === undefined && this.config.ids[folderKey(source.path)] === undefined;
  }

  /** What a source may be whose new place is shown: itself when it is gone or was taken for another folder, and what it was before that. */
  private async originsOf(id: string, source: WorkspaceSourceView): Promise<WorkspaceSourceView[]> {
    const here = fs.existsSync(source.path);
    const mistaken = here && (await othernessOf(source, source.path, this.knownNotes))?.maybeSame === false;
    const before = this.deviceOf(id).earlier?.[source.name];
    const vaultId = before === undefined || fs.existsSync(before) ? undefined : this.config.ids[folderKey(before)];
    return [...(here && !mistaken ? [] : [source]), ...(vaultId === undefined ? [] : [{ ...source, path: before!, vaultId }])];
  }

  /** A main folder is known by the workspace file in it. While the old one is there, the workspace goes on in it. */
  private async locateMain(id: string, source: WorkspaceSourceView, folder: string): Promise<void> {
    if (fs.existsSync(source.path)) {
      return;
    }
    if (await this.isMain(id, source, folder)) {
      await this.movedOutside({ from: source.path, to: folder });
    }
  }

  private async isMain(id: string, source: WorkspaceSourceView, folder: string): Promise<boolean> {
    const other = this.deviceOf(id).definitionIn === 'main' ? undefined : await othernessOf(source, folder, this.knownNotes);
    if (other === null || (other === undefined && this.existingAt(folder)?.id === id)) {
      return true;
    }
    if (other?.maybeSame === true) {
      return (await askWhichFolder(source.name, folder, other, false)) === 'same';
    }
    await sayNotMain(source.name, folder);
    return false;
  }

  /**
   * Moves the definition (req-508): into the main folder (`main`) or into one of the
   * workspace's repositories, so whoever has that repository can open the workspace. Drey
   * writes the file and removes the old one; committing it is the owner's.
   */
  setDefinitionIn(id: string, where: string): WorkspaceState {
    const device = this.deviceOf(id);
    if (device.definitionIn === where) {
      return this.state();
    }
    const view = this.viewOf(id);
    const repo = view.sources.find((s) => s.kind === 'repository' && s.name === where);
    if (where !== 'main' && (repo === undefined || !repo.exists)) {
      throw new Error(`"${where}" is not a repository of this workspace on this device.`);
    }
    const entry = this.entryOf(id);
    const moved: WorkspaceDeviceEntry = { ...device, definitionIn: where };
    this.saveDevice(moved);
    try {
      this.moveDefinition(entry, definitionFileOf(moved));
    } catch (error) {
      this.saveDevice(device);
      throw error;
    }
    this.reload();
    return this.state();
  }

  setNewWorkspacesIn(folder: string): WorkspaceState {
    if (folder.trim() !== '') {
      this.save({ ...this.config, newWorkspacesIn: path.resolve(folder) });
    }
    return this.state();
  }

  /** The one folder that stands beside every project (ADR-0149); null takes it away. No file is moved or removed. */
  setNotesFolder(folderIn: string | null): WorkspaceState {
    if (folderIn === null) {
      this.save(withoutNotes(this.config));
    } else {
      this.save(withNotes(this.config, this.notesEntry(path.resolve(folderIn))));
    }
    this.reload();
    return this.state();
  }

  /** The workspace whose main folder `folder` is; one that is none yet gets its file, which holds its marks. */
  private notesEntry(folder: string): WorkspaceDeviceEntry {
    const views = this.catalog?.views ?? [];
    const refused = projectsOf(this.config).length === 0 ? 'Create a workspace first: the notes folder stands beside one.' : notesFolderRefusal(folder, views);
    if (refused !== null) {
      throw new Error(refused);
    }
    const listed = this.config.workspaces.find((w) => folderKey(w.mainFolder) === folderKey(folder));
    if (listed !== undefined) {
      return listed;
    }
    const existing = this.existingAt(folder);
    const twin = views.find((v) => v.id === existing?.id);
    if (twin !== undefined) {
      throw new Error(`This folder holds the file of the workspace "${twin.name}", which lies in ${twin.mainFolder}.`);
    }
    const name = path.basename(folder) || folder;
    const id = existing?.id ?? mintWorkspaceId(name, new Set(views.map((v) => v.id)));
    const device: WorkspaceDeviceEntry = { id, name: existing?.name ?? name, mainFolder: folder, definitionIn: 'main', paths: {} };
    if (existing === null) {
      this.writeDefinition(definitionFileOf(device), { id, name, icon: '', color: '', folders: [], purpose: '' }, '');
    }
    return device;
  }

  switchTo(id: string): void {
    if (!projectsOf(this.config).some((w) => w.id === id)) {
      throw new Error(`Unknown workspace: ${id}`);
    }
    this.save({ ...this.config, activeWorkspaceId: id });
    this.reload();
  }

  forget(id: string): WorkspaceState {
    this.save(withoutProject(this.config, id));
    this.reload();
    return this.state();
  }

  async openDefinition(id: string): Promise<void> {
    const error = await openFile(this.viewOf(id).definitionFile, (file) => shell.openPath(file));
    if (error !== '') {
      throw new Error(error);
    }
  }

  async pickFolder(title: string): Promise<string | null> {
    const result = await dialog.showOpenDialog({ title, properties: ['openDirectory', 'createDirectory'] });
    refocusRenderer();
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  }

  /**
   * Makes each new repository (req-644b): its folder, `git init -b main`, an empty first commit.
   * Null when all are made; else git's reason, and the folders made so far are removed again.
   */
  private async initRepositories(folders: readonly string[]): Promise<string | null> {
    const made: string[] = [];
    for (const folder of folders) {
      const existed = fs.existsSync(folder);
      await fs.promises.mkdir(folder, { recursive: true });
      if (!existed) {
        made.push(folder);
      }
      const outcome = await this.gitRunner.initRepository(folder);
      if (!outcome.ok) {
        for (const gone of made) {
          fs.rmSync(gone, { recursive: true, force: true });
        }
        return `git init failed in ${path.basename(folder)}: ${outcome.detail}`;
      }
    }
    return null;
  }

  /** A definition file changed outside Drey (a hand edit, a pull) counts from the next reader on, not from the next start. */
  private refresh(): void {
    if (this.loadProblem !== null) {
      this.readListAgain();
    } else if (this.catalog !== null && this.catalog.entries.some((entry) => this.stamps.get(entry.definitionFile) !== definitionStamp(entry.definitionFile))) {
      this.reload();
      this.tellSoon();
    }
  }

  private marksHost(): MarksHost {
    return {
      refresh: () => this.refresh(),
      workspaces: () => (this.catalog?.views ?? []).map((view) => ({ id: view.id, name: view.name, pia: view.pia ?? PIA_ACCESS_INITIAL, unreadable: piaUnreadable(view.problems), away: !fs.existsSync(path.dirname(path.dirname(view.definitionFile))), sources: placedOf(view) })),
      unread: () => this.loadProblem !== null,
      changeLists: (id, change) => this.edit(id, (def) => ({ ...def, ...listsNow(def, change(def.pia ?? PIA_ACCESS_INITIAL)) }), { pia: true }),
      sourcesMoved: (from, to) => this.sourcesMoved(from, to),
      changed: () => this.emit(true),
      folderStands,
    };
  }

  /** The same for the marks of text from others; the folders themselves are moved by the first host. */
  private foreignHost(): MarksHost {
    const host = this.marksHost();
    return {
      ...host,
      workspaces: () => host.workspaces().map((workspace) => {
        const view = this.viewOf(workspace.id);
        return { ...workspace, pia: marksOf(view.foreign), unreadable: foreignUnreadable(view.problems) };
      }),
      changeLists: (id, change) => this.edit(id, (def) => ({ ...def, ...foreignNow(def, change(marksOf(def.foreign))) }), { foreign: true }),
      sourcesMoved: () => undefined,
    };
  }

  /**
   * The folder the device knows at `from` lies in `to`, moved by another program: whatever hangs on its id is found
   * again, for each folder in it too and in every workspace that holds one. `shown`: the source it was shown for, which
   * may be known at another place by now.
   */
  private async movedOutside(trip: FolderTrip, shown?: { readonly id: string; readonly name: string }): Promise<void> {
    const trips = [trip];
    for (const beside of tripsBeside(this.catalog?.views ?? [], trip)) {
      const twice = trips.some((one) => folderKey(one.from) === folderKey(beside.from));
      if (!twice && (await othernessOf(beside.source, beside.to, this.knownNotes)) === null) {
        trips.push(beside);
      }
    }
    const views = this.catalog?.views ?? [];
    const moved = trips.reduce((config, one) => configAfterMove(config, views, one).config, this.config);
    const placed = moved.workspaces.map((w) => (w.id !== shown?.id ? w : { ...withoutEarlier(w, shown.name), paths: { ...w.paths, [shown.name]: trip.to } }));
    this.relocate({ ...moved, workspaces: placed });
  }

  /** The folders lie where `next` says. Their marks are written first; whatever fails, nothing is changed. */
  private relocate(next: WorkspaceConfigFile, also?: ReadonlyMap<string, AlsoChanged>): void {
    if (this.catalog === null) {
      return;
    }
    const undo: (() => void)[] = [];
    try {
      for (const lists of planRelocation(this.catalog, next, also)) {
        undo.push(this.writeLists(lists));
      }
      this.save(next);
    } catch (error) {
      undo.forEach((back) => back());
      throw error;
    } finally {
      this.reload();
    }
  }

  /** Writes the access lists into a workspace's file where that lies; what is returned puts the old text back. */
  private writeLists({ entry, pia, foreign }: ListsAlong): () => void {
    const current = readDefinitionText(entry.definitionFile);
    if (listsUnreadable(current ?? '')) {
      throw new Error('The access lists in the workspace file cannot be read. Nothing was changed.');
    }
    const definition = definitionNow(current, entry, entry.device);
    this.writeDefinition(entry.definitionFile, { ...definition, ...listsNow(definition, pia), ...foreignNow(definition, foreign) }, current ?? '');
    return () => (current === null ? fs.rmSync(entry.definitionFile, { force: true }) : atomicWriteFileSync(entry.definitionFile, current));
  }

  /** Every source and main folder in `from` lies in `to` now: this device's paths, the ids and the layout hints follow. */
  private sourcesMoved(from: string, to: string): void {
    const { config, sources: moved } = configAfterMove(this.config, this.catalog?.views ?? [], { from, to });
    this.keep(config); // the folder has moved already
    this.reload();
    for (const [id, sources] of moved) {
      const folders = new Map(sources);
      if (folders.size > 0) {
        this.edit(id, (def, mainFolder) => ({ ...def, folders: def.folders.map((f) => (folders.has(f.name) && f.path !== undefined ? { ...f, path: writeSourcePath(mainFolder, folders.get(f.name)!) } : f)) }));
      }
    }
  }

  private reload(): void {
    // Taken before the files are read: a change in between is seen by the next look.
    this.stamps = new Map(this.config.workspaces.map((w) => [definitionFileOf(w), definitionStamp(definitionFileOf(w))]));
    const entries = this.config.workspaces.map((w) => readEntry(w, this.catalog?.entries.find((e) => e.definition.id === w.id)));
    const renamed = this.config.workspaces.map((w, i) => ({ ...w, id: entries[i].definition.id, name: entries[i].definition.name }));
    const changed = renamed.some((n, i) => n.id !== this.config.workspaces[i].id || n.name !== this.config.workspaces[i].name);
    if (changed) {
      // An adopted definition may bring its own id: the active workspace follows it.
      const was = this.config.workspaces.findIndex((w) => w.id === this.config.activeWorkspaceId);
      const activeWorkspaceId = was < 0 ? this.config.activeWorkspaceId : renamed[was].id;
      const notes = this.config.workspaces.findIndex((w) => w.id === this.config.notesWorkspaceId);
      this.config = { ...this.config, workspaces: renamed, activeWorkspaceId, ...(notes < 0 ? {} : { notesWorkspaceId: renamed[notes].id }) };
    }
    const known = withPlainIds(this.config.ids, this.vaults.plainFolders());
    const idsKept = known !== this.config.ids;
    this.config = idsKept ? { ...this.config, ids: { ...known } } : this.config;
    const { views, ids, idsChanged } = (this.catalog = readCatalog(this.config, entries));
    const workspaces = this.config.workspaces.map((w, i) => (entries[i].fresh === true ? remembering(w, entries[i].definition, views[i]) : w));
    const outdated = this.unsaved || idsChanged || idsKept || changed || workspaces.some((w, i) => w !== this.config.workspaces[i]);
    // The lists count before anything is written: a config that cannot be saved holds no mark back.
    this.vaults.useWorkspace(this.catalog.vaultState);
    this.noteFoldersSink?.(this.activeNoteFolders());
    if (outdated) {
      this.keep({ ...this.config, workspaces, ids });
    }
  }

  /** Where the notes folder takes daily notes: its own workspace file names the folders, else this device (ADR-0149). Null = none is chosen. */
  dailyNotesHome(): DailyNotesHome | null {
    return notesHomeOf(this.catalog?.views ?? [], this.deviceFolders?.());
  }

  /** Where a new note of a day goes instead of `at`, which a tool named in a project's daily folder; null: it may be made there. */
  dayNoteElsewhere(at: DailyNotePlace): DailyNotePlace | null {
    return dayNoteElsewhere(this.catalog?.views ?? [], this.deviceFolders?.(), at);
  }

  /** The prompts folder of the workspace whose main folder `vaultId` is, as its file names it; undefined: it names none. */
  promptsDirOf(vaultId: string): string | undefined {
    return this.catalog?.views.find((view) => view.sources[0]?.vaultId === vaultId)?.noteFolders.prompts;
  }

  private activeNoteFolders(): NoteFoldersOfActive {
    return this.catalog?.views.find((view) => view.active)?.noteFolders ?? null;
  }

  /**
   * A clone ended. Its folder is now a source on disk (`true` to the listeners). When it was the
   * dialog's repository and brings a `.drey/workspace.md`, the workspace takes that shared
   * definition: name, icon, About and its other repositories; the one made in
   * the main folder goes, and nothing else is cloned until *Clone all*.
   */
  private cloneFinished(done: CloneDone): void {
    const key = cloneKey(done.workspaceId, done.name);
    const adopt = this.adoptOnClone.delete(key);
    if (done.outcome.ok && adopt && fs.existsSync(path.join(done.destination, WORKSPACE_FILE))) {
      this.adopt(done.workspaceId, done.name, done.destination);
    }
    if (this.config.workspaces.some((w) => w.id === done.workspaceId)) {
      this.reload();
      if (done.outcome.ok) {
        this.fillBranch(done.workspaceId, done.name, done.destination);
      }
    }
    this.emit(done.outcome.ok);
  }

  /** Writes the definition at `target` and removes the old file; a file already there is left alone. */
  private moveDefinition(entry: CatalogRead['entries'][number], target: string): void {
    // A repository that is the main folder itself shares its file: there is nothing to move.
    if (folderKey(target) === folderKey(entry.definitionFile)) {
      return;
    }
    if (fs.existsSync(target)) {
      throw new Error(`${target} already holds a workspace file.`);
    }
    // Both: written into the one, it would still lie in the other when that is back.
    assertFolderOf(target);
    assertFolderOf(entry.definitionFile);
    assertUtf8FileSync(entry.definitionFile);
    const current = readDefinitionText(entry.definitionFile);
    this.writeDefinition(target, definitionNow(current, entry, entry.definition), current ?? '');
    fs.rmSync(entry.definitionFile, { force: true });
  }

  private adopt(id: string, name: string, folder: string): void {
    const device = this.config.workspaces.find((w) => w.id === id);
    const entry = this.catalog?.entries.find((e) => e.definition.id === id);
    // Lists that cannot be read close the workspace; its file is not given up for another one.
    if (device === undefined || entry === undefined || closingOrMarksUnreadable(parseWorkspace(readDefinitionText(entry.definitionFile) ?? '', entry.definition).problems)) {
      return;
    }
    const target = path.join(folder, WORKSPACE_FILE);
    const text = fs.readFileSync(target, 'utf8');
    const shared = parseWorkspace(text, { id, name: entry.definition.name }).definition;
    const url = entry.definition.folders.find((f) => f.name === name)?.url ?? '';
    const own = shared.folders.find((f) => f.url !== undefined && sameRepositoryUrl(f.url, url))?.name ?? name;
    if (!shared.folders.some((f) => f.name === own)) {
      return; // the repository's own definition does not name it: not a shared workspace of this repository
    }
    const { [name]: _old, ...paths } = device.paths;
    const moved: WorkspaceDeviceEntry = { ...device, definitionIn: own, paths: { ...paths, [own]: folder } };
    // What was marked here while the clone ran goes along; a shared file that cannot take it is not adopted.
    const mine = definitionNow(readDefinitionText(entry.definitionFile), entry, entry.definition);
    const sources = [PIA_MAIN_SOURCE, ...shared.folders.map((f) => f.name)].map((key) => ({ key, path: key === PIA_MAIN_SOURCE ? device.mainFolder : sourceFolder(moved, key) }));
    const marked = withListsOf(shared, mine, { from: placedOf(this.viewOf(id)), to: sources });
    if (marked !== shared) {
      try {
        this.writeDefinition(target, marked, text);
      } catch {
        return;
      }
    }
    this.saveDevice(moved);
    fs.rmSync(entry.definitionFile, { force: true });
  }

  /**
   * req-645: a clone's `branch:` is written when it lands, taken from its HEAD — the remote's default
   * branch, or the unborn one of an empty remote (`init.defaultBranch`), never an assumed `main`.
   */
  private fillBranch(id: string, name: string, folder: string): void {
    const entry = this.catalog?.entries.find((e) => e.definition.id === id);
    const repo = entry?.definition.folders.find((f) => f.name === name);
    const head = gitHead(folder)?.branch;
    if (repo !== undefined && repo.branch === undefined && head !== undefined) {
      try {
        this.edit(id, (def) => ({ ...def, folders: def.folders.map((f) => (f.name === name ? { ...f, branch: head } : f)) }));
      } catch {
        // No caller to tell, from a finished clone: the file stays, and the state says what is wrong with it.
      }
    }
  }

  /** The `branch:` the definition names for a repository, if any. */
  private writtenBranch(id: string, name: string): string | undefined {
    return this.entryOf(id).definition.folders.find((f) => f.name === name)?.branch;
  }

  private emit(sourcesChanged: boolean): void {
    for (const listener of this.listeners) {
      listener(sourcesChanged);
    }
  }

  private register(device: WorkspaceDeviceEntry): void {
    const workspaces = [...this.config.workspaces.filter((w) => folderKey(w.mainFolder) !== folderKey(device.mainFolder)), device];
    this.save({ ...this.config, workspaces, activeWorkspaceId: this.config.activeWorkspaceId ?? device.id });
    this.reload();
  }

  /** The source lies in `folder` from now on, a folder of its own. Where it lay is kept while that is gone: it may turn up. */
  private setPath(id: string, name: string, folder: string): void {
    const device = this.deviceOf(id);
    const placed = placedOf(this.viewOf(id));
    const was = placed.find((source) => source.key === name);
    const moves = was !== undefined && relativeInside(was.path, folder) !== '';
    const earlier = moves && !fs.existsSync(was.path) && this.config.ids[folderKey(was.path)] !== undefined ? { ...device.earlier, [name]: device.earlier?.[name] ?? was.path } : device.earlier;
    // Where its old folder still lies in another source, that stays marked too.
    const stays = (rules: PiaAccess): readonly MarkChange[] => (moves && fs.existsSync(was.path) ? marksOfSource(rules, placed.filter((source) => source !== was), was).on : []);
    const { pia, foreign } = this.viewOf(id);
    const next = { ...device, paths: { ...device.paths, [name]: folder }, ...(earlier === undefined ? {} : { earlier }) };
    this.relocate({ ...this.config, workspaces: this.config.workspaces.map((w) => (w.id === id ? next : w)) }, new Map([[id, { pia: stays(pia ?? PIA_ACCESS_INITIAL), foreign: stays(marksOf(foreign)) }]]));
  }

  private saveDevice(device: WorkspaceDeviceEntry): void {
    this.save({ ...this.config, workspaces: this.config.workspaces.map((w) => (w.id === device.id ? device : w)) });
  }

  /** `changes`: the change is one of the access lists or of the marks for text from others, refused while those cannot be read whole. */
  private edit(id: string, change: (def: WorkspaceDefinition, mainFolder: string) => WorkspaceDefinition, changes: { readonly pia?: boolean; readonly foreign?: boolean } = {}): void {
    const entry = this.entryOf(id);
    const current = readDefinitionText(entry.definitionFile);
    try {
      assertFolderOf(entry.definitionFile);
      if ((changes.pia === true && listsUnreadable(current ?? '')) || (changes.foreign === true && marksUnreadable(current ?? ''))) {
        throw new Error('The access lists in the workspace file cannot be read. Nothing was changed.');
      }
      const definition = definitionNow(current, entry, this.deviceOf(id));
      this.writeDefinition(entry.definitionFile, change(definition, entry.mainFolder), current ?? '');
    } finally {
      // Refused or written, the state shows the file as it is.
      this.reload();
    }
  }

  private entryOf(id: string): CatalogRead['entries'][number] {
    const entry = this.catalog?.entries.find((e) => e.definition.id === id);
    if (entry === undefined) {
      throw new Error(`Unknown workspace: ${id}`);
    }
    return entry;
  }

  private deviceOf(id: string): WorkspaceDeviceEntry {
    const device = this.config.workspaces.find((w) => w.id === id);
    if (device === undefined) {
      throw new Error(`Unknown workspace: ${id}`);
    }
    return device;
  }

  private viewOf(id: string): WorkspaceView {
    const view = this.catalog?.views.find((v) => v.id === id);
    if (view === undefined) {
      throw new Error(`Unknown workspace: ${id}`);
    }
    return view;
  }

  /** The next of the offered colours no workspace on this device uses yet. */
  private nextColor(): string {
    const used = new Set((this.catalog?.views ?? []).map((v) => v.color));
    return WORKSPACE_COLORS.find((c) => !used.has(c)) ?? WORKSPACE_COLORS[(this.catalog?.views.length ?? 0) % WORKSPACE_COLORS.length];
  }

  /** The workspace a folder already holds, read from its definition; null when it holds none. */
  private existingAt(folder: string): WorkspaceDefinition | null {
    const file = path.join(folder, WORKSPACE_FILE);
    if (!fs.existsSync(file)) {
      return null;
    }
    const base = path.basename(folder);
    return parseWorkspace(fs.readFileSync(file, 'utf8'), { id: mintWorkspaceId(base, new Set()), name: base }).definition;
  }

  /** `current` is the text this definition replaces, read once by the caller ('' for a new file). */
  private writeDefinition(file: string, definition: WorkspaceDefinition, current: string): void {
    assertUtf8FileSync(file);
    const guarded = keepUnreadable(current, definition);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    atomicWriteFileSync(file, serializeWorkspace(guarded, lineEndingOf(current)));
  }

  /** A change someone asked for: refused whole when it cannot be written. */
  private save(config: WorkspaceConfigFile): void {
    if (this.loadProblem !== null) {
      throw new Error(UNREAD_LIST);
    }
    writeWorkspaceConfig(config, this.configFile);
    this.config = config;
    this.unsaved = false;
  }

  /** What is true already: it counts from now on, and is written again with the next reload when it cannot be written. */
  private keep(config: WorkspaceConfigFile): void {
    this.config = config;
    try {
      this.save(config);
    } catch (error) {
      this.unsaved = true;
      console.warn(`[drey] the workspace config was not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/** The folder a definition file lies in is never made anew: an empty one would pass for the real one. */
function assertFolderOf(definitionFile: string): void {
  if (!fs.existsSync(path.dirname(path.dirname(definitionFile)))) {
    throw new Error('The folder of this workspace is not there. Nothing was changed.');
  }
}

function withoutEarlier({ earlier, ...device }: WorkspaceDeviceEntry, name: string): WorkspaceDeviceEntry {
  const rest = Object.entries(earlier ?? {}).filter(([key]) => key !== name);
  return rest.length === 0 ? device : { ...device, earlier: Object.fromEntries(rest) };
}

const UNREAD_LIST = 'The list of workspaces on this computer cannot be read. Repair workspace-config.json and Drey reads it by itself, or delete it and restart Drey to start over.';

function cloneKey(id: string, name: string): string {
  return JSON.stringify([id, name]);
}

/** `base`, or `base-2` … while the name is taken; the result is added to `taken`. */
function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let n = 2; taken.has(name); n++) {
    name = `${base}-${n}`;
  }
  taken.add(name);
  return name;
}

/**
 * What the dialog clones (req-644b): its clone rows, then the older `url` / `urls` fields
 * (each into a folder named after the repository). Nothing with *Use existing folder…*'s
 * folder taken as it is and no clone rows.
 */
function clonesOf(request: NewWorkspaceRequest, useExisting: boolean): { url: string; folder: string; branch?: string }[] {
  const urls = useExisting ? [] : [request.url ?? '', ...(request.urls ?? [])];
  const rows = (request.clones ?? []).map((c) => ({ url: c.url.trim(), folder: c.folder.trim() === '' ? repositoryNameOf(c.url) : c.folder, branch: c.branch }));
  const plain = urls.map((u) => u.trim()).filter((u) => u !== '').map((url) => ({ url, folder: repositoryNameOf(url), branch: undefined }));
  return [...rows, ...plain].filter((c) => c.url !== '').map((c) => ({ url: c.url, folder: workspaceFolderName(c.folder), branch: c.branch }));
}

/** A repository entry's `branch` key: only a named branch is written (req-645). */
function branchField(branch: string | undefined): { branch?: string } {
  const clean = branch?.trim() ?? '';
  return clean === '' ? {} : { branch: clean };
}

/** The new empty repositories (req-644b): a unique name, the folder inside the main folder and its layout hint. */
function newRepositoriesOf(request: NewWorkspaceRequest, mainFolder: string, names: Set<string>): { name: string; folder: string; written: string }[] {
  return (request.newRepositories ?? [])
    .filter((f) => f.trim() !== '')
    .map((given) => {
      const name = uniqueName(workspaceFolderName(given), names);
      const folder = cloneFolderOf(mainFolder, name);
      return { name, folder, written: writeSourcePath(mainFolder, folder) };
    });
}

/** The repository a shared definition names for this checkout: by folder name, else its only one. */
function repositoryIn(definition: WorkspaceDefinition, folder: string): string | null {
  const base = path.basename(folder).toLowerCase();
  const folders = definition.folders.filter((f) => f.readOnly !== true);
  const byName = folders.find((f) => f.name.toLowerCase() === base);
  if (byName !== undefined) {
    return byName.name;
  }
  return folders.length === 1 ? folders[0].name : null;
}

/**
 * Why a Location cannot take a new workspace, or null (req-535): a new folder or a clone needs
 * a missing or empty folder; *Use existing folder…* needs one that exists.
 */
function locationProblem(folder: string, useExisting: boolean): string | null {
  if (useExisting) {
    return isDirectory(folder) ? null : 'This folder does not exist.';
  }
  return fs.existsSync(folder) && !isEmptyFolder(folder) ? 'This folder is not empty.' : null;
}

function isRepository(folder: string): boolean {
  return fs.existsSync(path.join(folder, '.git'));
}

/**
 * The workspace folder as its own repository (req-646): an existing Git repository used as the
 * main folder (or added as a source) is the crew's repository too. Named after the folder in
 * lower case, git's habit, so it does not take the workspace's own name; its path is `.`.
 */
function ownRepository(mainFolder: string, names: Set<string>): { name: string; path: string } {
  const base = workspaceFolderName(path.basename(path.resolve(mainFolder)).toLowerCase());
  return { name: uniqueName(base, names), path: '.' };
}

function isDirectory(folder: string): boolean {
  try {
    return fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function isEmptyFolder(folder: string): boolean {
  try {
    return fs.readdirSync(folder).length === 0;
  } catch {
    return false;
  }
}

/** Folders as sources: a unique name (the basename, `-2` … on a clash), the absolute folder and its layout hint. */
function uniqueNamed(
  folders: readonly string[],
  mainFolder: string,
  taken: Set<string> = new Set(),
): { name: string; folder: string; written: string; given: string }[] {
  return folders
    .filter((f) => f.trim() !== '')
    .map((given) => {
      const folder = path.resolve(given);
      const base = path.basename(folder) || 'folder';
      let name = base;
      for (let n = 2; taken.has(name); n++) {
        name = `${base}-${n}`;
      }
      taken.add(name);
      return { name, folder, written: writeSourcePath(mainFolder, folder), given };
    });
}

/** The `docs` key after a Settings edit: a folder inside the main folder, '' removes it, undefined keeps it. */
function docsPatch(def: WorkspaceDefinition, folder: string | undefined): Partial<WorkspaceDefinition> {
  if (folder === undefined) {
    return {};
  }
  const written = folder.trim();
  return { docs: written === '' ? undefined : { source: 'main', folder: written } };
}

/**
 * The `chats` key after a Settings edit (req-599): a normalized folder inside the main folder,
 * '' or `chats` removes the key, undefined keeps it. A folder that cannot hold chats is written
 * as typed: the parser refuses it, the workspace falls back to `chats` and the card's problems
 * line says why.
 */
/**
 * The deny list after a Settings edit (req-676): entries trimmed, blanks dropped, an empty list
 * removes the key, undefined keeps it. An entry that is not a pattern is written as typed: the parser
 * refuses it and the Workspace file card says why; the built-in list holds either way.
 */
function denyPatch(entries: readonly string[] | undefined): Partial<WorkspaceDefinition> {
  if (entries === undefined) {
    return {};
  }
  const kept = entries.map((entry) => entry.trim()).filter((entry) => entry !== '');
  return { deny: kept.length === 0 ? undefined : kept };
}

/**
 * req-934: `language:` after a Settings edit — '' and the language a missing key already means remove it
 * (`projectLanguageKeyOf`), another language sets it; undefined keeps it.
 */
function languagePatch(value: ProjectLanguage | '' | undefined): Partial<WorkspaceDefinition> {
  return value === undefined ? {} : { language: projectLanguageKeyOf(value) };
}

/** `pia:` after one change of the lists (req-814), applied to what the file holds now. */
function piaPatch(def: WorkspaceDefinition, change: PiaChange | undefined): Partial<WorkspaceDefinition> {
  if (change === undefined) {
    return {};
  }
  const pia = def.pia ?? PIA_ACCESS_INITIAL;
  if (piaChangeOutdated(pia, change)) {
    throw new Error('The access lists in the workspace file changed. Nothing was changed.');
  }
  return { pia: applyPiaChange(pia, change) };
}

function chatsPatch(folder: string | undefined): Partial<WorkspaceDefinition> {
  if (folder === undefined) {
    return {};
  }
  const reading = readChatsDir(folder);
  if (!reading.ok) {
    return { chats: folder.trim() };
  }
  return { chats: reading.folder === DEFAULT_CHATS_DIR ? undefined : reading.folder };
}

/**
 * One note folder after a Settings edit (req-600): normalized, '' removes the key (the device's
 * setting applies again), undefined keeps it. A folder that cannot be used is written as typed:
 * the parser refuses it, the device's setting applies and the Workspace file card says why.
 */
function noteFolderPatch(key: 'daily' | 'templates' | 'prompts', folder: string | undefined): Partial<WorkspaceDefinition> {
  if (folder === undefined) {
    return {};
  }
  const reading = readMainFolderPath(key, folder);
  if (!reading.ok) {
    return { [key]: folder.trim() };
  }
  return { [key]: reading.folder === '' ? undefined : reading.folder };
}
