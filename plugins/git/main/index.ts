import { access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { MainPluginContext, MainPluginModule } from '../../../shared/plugin-api';
import {
  BRANCH_FORMAT,
  LOG_FORMAT,
  STASH_FORMAT,
  intoRepoPath,
  isCommitId,
  isPlausibleBranchName,
  parseBranches,
  parseLog,
  parseNameStatus,
  parseStashList,
  parseStatus,
  prefixStatusPaths,
  toRepoPath,
  type GitBranch,
  type GitLogEntry,
  type GitStash,
  type GitStatus,
  type VaultGitState,
} from '../shared/status';
import { conflictedFiles, conflictsBeside, filesWithMarkers } from './conflict-markers';
import { gitSideOf, sidesWithFile } from './conflict-sides';
import { SCAN_LIMIT, discoverRepos, repositoryAppeared, type DiscoveredRepo } from './discover';
import { gitDirOf, lastFetchOf } from './git-dirs';
import { GitError, GitRunner } from './git-runner';
import { pullArguments, pullRebases, refuseInTheWay, type Incoming } from './in-the-way';
import { stageCalls, stashPushCall } from './machine-state-args';
import { openFolder } from './open-folder';
import { startPipeline } from './pipeline';
import { REBASE_CONTINUE, readOperation } from './operation';
import { RewriteAnnouncer } from './rewrite-announcer';
import { stashPlace } from './stash-entry';
import { StatusRounds } from './status-rounds';
import { overwrittenBySwitch } from './switch-refusal';
import { RefusedError, UnsavedTabsError, refuseUnsaved } from './unsaved-tabs';

/**
 * The Git plugin's main entry (milestone 65, ADR-0065): which registered
 * vaults live in a Git repository, their status, and the commands the
 * Source control panel runs. Everything goes through the installed `git`
 * (`GitRunner`); this file sequences the calls and tells the app when a
 * command rewrote the working tree (`ctx.vault.announceChanges`).
 *
 * A vault is the repository root or a folder inside it. Status, "stage
 * all" and the change lists are limited to the vault folder; a commit is
 * git's commit -- it takes whatever is staged, which is why the state
 * reports `stagedOutside`.
 */

/** Where a vault sits in its repository. */
interface Repo {
  /** Absolute repository root. */
  readonly root: string;
  /** The vault folder inside the repository, trailing slash; `''` for the root. */
  readonly prefix: string;
  /** Absolute vault folder -- the cwd of every vault-scoped command. */
  readonly cwd: string;
  /** Absolute git directory (`.git`, or the worktree's own) -- where a merge or rebase keeps its state. */
  readonly gitDir: string;
  /**
   * The repository's folder inside the vault (T-0045): `''` for the
   * vault's own repository, the scan folder for a discovered one.
   */
  readonly subPath: string;
}

type Located = { kind: 'repo'; repo: Repo } | { kind: 'none'; detail?: string } | { kind: 'no-git' };

const REFRESH_DEBOUNCE_MS = 250;
const LOG_LIMIT = 50;
const FILE_LOG_LIMIT = 100;

function vaultIdOf(payload: unknown): string {
  const id = (payload as { vaultId?: unknown } | null)?.vaultId;
  if (typeof id !== 'string' || id === '') {
    throw new Error('No folder given.');
  }
  return id;
}

/** Same forward-slash folder compare, case-insensitive on Windows. */
function sameFolder(a: string, b: string): boolean {
  const key = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);
  return key(a) === key(b);
}

function stringOf(payload: unknown, key: string): string {
  const value = (payload as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value : '';
}

function stashIdOf(payload: unknown): string {
  const id = stringOf(payload, 'id');
  if (!isCommitId(id)) {
    throw new Error('No stash given.');
  }
  return id;
}

function pathsOf(payload: unknown): string[] {
  const paths = (payload as { paths?: unknown } | null)?.paths;
  return Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string' && p !== '') : [];
}

/** Ends what goes on by itself. */
let stop: (() => void) | null = null;

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    let gitPath = ((await ctx.config.get<string>('gitPath')) ?? '').trim();
    const git = new GitRunner(() => (gitPath === '' ? 'git' : gitPath));
    const rewritten = new RewriteAnnouncer(ctx.vault);

    const located = new Map<string, Located>();
    const states = new Map<string, VaultGitState>();
    const rounds = new StatusRounds();
    const running = new Map<string, AbortController>();
    /** Repositories the scan found below a vault that is no repository itself (T-0045). */
    const discovered = new Map<string, readonly DiscoveredRepo[]>();
    /** The status entries of those found repositories, per vault, in scan order. */
    const discoveredStates = new Map<string, readonly VaultGitState[]>();
    /**
     * Vault display names, for refusal messages that name the vault.
     * Filled at activation (a registry read — activation must not block
     * on git) so a refusal before the first status round still names the
     * vault; every refresh round keeps it current.
     */
    let vaultNames = new Map<string, string>((await ctx.vault.listVaults()).map((v) => [v.id, v.name]));

    const locate = async (vaultId: string): Promise<Located> => {
      const cached = located.get(vaultId);
      if (cached !== undefined) {
        return cached;
      }
      const current = rounds.lookUp();
      const vault = (await ctx.vault.listVaults()).find((v) => v.id === vaultId);
      let result: Located;
      if (vault === undefined) {
        result = { kind: 'none' };
      } else if (!vault.exists) {
        result = { kind: 'none', detail: ctx.i18n.t('git.main.folder_missing', { path: vault.path }) };
      } else {
        try {
          const out = await git.run(
            vault.path,
            ['rev-parse', '--show-toplevel', '--show-prefix', '--absolute-git-dir'],
            { readOnly: true },
          );
          const [root = '', prefix = '', gitDir = ''] = out.split(/\r?\n/);
          result = { kind: 'repo', repo: { root, prefix, cwd: vault.path, gitDir, subPath: '' } };
        } catch (error) {
          if (error instanceof GitError && error.kind === 'not-found') {
            result = { kind: 'no-git' };
          } else {
            const message = error instanceof Error ? error.message : String(error);
            // "Not a repository" is the ordinary case and needs no detail; anything else does: dubious ownership,
            // or a linked worktree whose repository is gone (git then names that one folder).
            result = /not a git repository \(or any/i.test(message) ? { kind: 'none' } : { kind: 'none', detail: message };
          }
        }
      }
      if (current()) {
        located.set(vaultId, result);
      }
      return result;
    };

    /** The vault's repository, or a throw the panel shows as it is. */
    const repoOf = async (vaultId: string, subPath = '', scan = discovered.get(vaultId) ?? []): Promise<Repo> => {
      if (subPath !== '') {
        // A discovered repository: revalidated against the CURRENT scan —
        // a folder deleted since must never hand out a stale cwd.
        const match = scan.find((r) => sameFolder(r.subPath, subPath));
        if (match === undefined) {
          throw new Error(`No repository "${subPath}" was found under this folder. Refresh the status.`);
        }
        try {
          await access(join(match.root, '.git'));
        } catch {
          throw new Error(`The repository "${subPath}" under this folder is gone. Refresh the status.`);
        }
        return { root: match.root, prefix: '', cwd: match.root, gitDir: await gitDirOf(match.root), subPath };
      }
      const found = await locate(vaultId);
      if (found.kind === 'no-git') {
        throw new Error('git was not found. Install Git or set its path in Settings.');
      }
      if (found.kind === 'none') {
        throw new Error(found.detail ?? 'This folder is not a Git repository.');
      }
      return found.repo;
    };

    /**
     * The discovered-repository guard (T-0045): a repository the scan
     * found under a parent vault is read-only — one click on "Register
     * as vault" grants work rights. FIRST statement of every mutating
     * handler, before any repository is located or git runs: the scan
     * can surface a structured repository (a tickets repo) that no
     * plugin claimed, so refusing here is the only airtight boundary.
     */
    const refuseDiscovered = (payload: unknown): void => {
      const subPath = stringOf(payload, 'subPath');
      if (subPath === '') {
        return;
      }
      const vaultId = vaultIdOf(payload);
      throw new Error(
        `This repository was found under "${vaultNames.get(vaultId) ?? vaultId}" and is read-only here. Add it as a folder to work with it.`,
      );
    };

    /**
     * The plugin-managed guard (SDK 1.32, ADR-0082): a vault another
     * plugin structurally manages keeps its full read surface — the
     * free-form mutations are refused, the manager's own flows write
     * the history. FIRST statement of every guarded handler: no repo
     * needs to be located to refuse.
     */
    const refuseIfManaged = (vaultId: string): void => {
      const manager = ctx.vault.managedBy(vaultId);
      if (manager !== null) {
        throw new Error(
          `Managed by ${manager}: staging, committing, discarding, pulling and pushing are disabled for this folder.`,
        );
      }
    };

    const countStashes = async (repo: Repo): Promise<number> => {
      try {
        const out = await git.run(repo.root, ['stash', 'list', '--format=%gd'], { readOnly: true });
        return out.split(/\r?\n/).filter((l) => l !== '').length;
      } catch {
        return 0;
      }
    };

    const hasRemote = async (repo: Repo, upstream: string | null): Promise<boolean> =>
      upstream !== null || (await git.run(repo.root, ['remote'], { readOnly: true })).trim() !== '';

    const computeState = async (vaultId: string, subPath = '', scan?: readonly DiscoveredRepo[]): Promise<VaultGitState> => {
      if (subPath !== '') {
        // A discovered repository: repository-relative paths parsed with
        // no prefix, then re-mapped into vault-relative ones, so "Open
        // file", diffs and decorations all address vault paths.
        const repo = await repoOf(vaultId, subPath, scan);
        const out = await git.run(
          repo.cwd,
          ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all', '--', '.'],
          { readOnly: true },
          repo.root,
        );
        const status = prefixStatusPaths(parseStatus(out, ''), subPath);
        const [operation, fetchedAt, stashCount] = await Promise.all([
          readOperation(repo.gitDir),
          lastFetchOf(repo.gitDir),
          countStashes(repo),
        ]);
        return {
          vaultId,
          state: 'ok',
          root: repo.root,
          prefix: '',
          status,
          stagedOutside: 0,
          conflictsOutside: [],
          operation,
          fetchedAt,
          stashCount,
          hasRemote: await hasRemote(repo, status.upstream),
          managedBy: null,
          subPath,
          discovered: true,
        };
      }
      const found = await locate(vaultId);
      if (found.kind === 'no-git') {
        return { vaultId, state: 'no-git' };
      }
      if (found.kind === 'none') {
        return { vaultId, state: 'not-a-repo', ...(found.detail === undefined ? {} : { detail: found.detail }) };
      }
      const { repo } = found;
      const out = await git.run(
        repo.cwd,
        ['status', '--porcelain=v2', '-z', '--branch', '--untracked-files=all', '--', '.'],
        { readOnly: true },
        repo.root,
      );
      const status = parseStatus(out, repo.prefix);
      let stagedOutside = 0;
      if (repo.prefix !== '') {
        const all = await git.run(repo.root, ['diff', '--cached', '--name-only', '-z'], { readOnly: true });
        const total = all.split('\0').filter((p) => p !== '').length;
        stagedOutside = Math.max(0, total - status.staged.length);
      }
      const [operation, fetchedAt, stashCount] = await Promise.all([
        readOperation(repo.gitDir),
        lastFetchOf(repo.gitDir),
        countStashes(repo),
      ]);
      return {
        vaultId,
        state: 'ok',
        root: repo.root,
        prefix: repo.prefix,
        status,
        stagedOutside,
        conflictsOutside: operation === null ? [] : await conflictsBeside(git, repo),
        operation,
        fetchedAt,
        stashCount,
        hasRemote: await hasRemote(repo, status.upstream),
        managedBy: ctx.vault.managedBy(vaultId),
        subPath: '',
        discovered: false,
      };
    };

    /** The vault and every other one known to lie in the same repository: a command there changes their status too. */
    const sameRepository = (vaultId: string): string[] => {
      const own = located.get(vaultId);
      if (own?.kind !== 'repo') {
        return [vaultId];
      }
      const { root } = own.repo;
      const others = [...located].filter(([id, at]) => id !== vaultId && at.kind === 'repo' && sameFolder(at.repo.root, root));
      return [vaultId, ...others.map(([id]) => id)];
    };

    /** Everything known about these vaults, found repositories included, in the order of the vaults. */
    const listStates = (vaults: ReadonlyArray<{ readonly id: string }>): VaultGitState[] =>
      vaults.flatMap(({ id }) => {
        const own = states.get(id);
        return [...(own !== undefined ? [own] : []), ...(discoveredStates.get(id) ?? [])];
      });

    /** Recomputes every vault's (or one vault's) state and pushes the full list. */
    const refreshNow = async (only?: string): Promise<VaultGitState[]> => {
      const round = rounds.begin();
      const current = rounds.lookUp();
      const vaults = await ctx.vault.listVaults();
      vaultNames = new Map(vaults.map((v) => [v.id, v.name]));
      const registered = new Set(vaults.map((v) => v.id));
      for (const id of [...states.keys()]) {
        if (!registered.has(id)) {
          states.delete(id);
          located.delete(id);
          discovered.delete(id);
          discoveredStates.delete(id);
        }
      }
      const targets = only !== undefined && registered.has(only) ? sameRepository(only) : vaults.map((v) => v.id);
      await Promise.all(
        targets.map(async (id) => {
          const vault = vaults.find((v) => v.id === id);
          try {
            // D-161 review: a vault known to be no repository is looked at
            // cheaply for a new one (a git init, a clone at its top); only
            // then is it located and scanned again.
            const known = discovered.get(id);
            if (vault !== undefined && vault.exists && located.get(id)?.kind === 'none' && known !== undefined) {
              const others = vaults.filter((v) => v.id !== id && v.exists).map((v) => resolve(v.path));
              if (await repositoryAppeared(vault.path, known, others)) {
                located.delete(id);
                discovered.delete(id);
              }
            }
            const own = await computeState(id);
            // The repository scan (T-0045): only a vault that is no
            // repository itself, and only where git exists — a vault
            // with `no-git` keeps its vault-level entry and finds
            // nothing it could report below.
            // D-161: the scan's result stands until a round without a path
            // or a relocate clears it -- a status round (a save, the window
            // focus) never walks a plain folder three levels deep again.
            if (own.state === 'not-a-repo' && vault !== undefined && vault.exists) {
              let repos = discovered.get(id);
              if (repos === undefined) {
                const skipRoots = vaults
                  .filter((v) => v.id !== id && v.exists)
                  .map((v) => resolve(v.path));
                const scan = await discoverRepos(vault.path, skipRoots);
                if (scan.clipped) {
                  ctx.log(
                    `repository scan under vault ${id} found more than ${SCAN_LIMIT} repositories; showing the first ${SCAN_LIMIT}`,
                    'warn',
                  );
                }
                repos = scan.repos;
                if (current()) {
                  discovered.set(id, repos);
                }
              }
              const entries: VaultGitState[] = [];
              for (const repo of repos) {
                try {
                  entries.push(await computeState(id, repo.subPath, repos));
                } catch (error) {
                  ctx.log(`status of repository ${repo.subPath} under vault ${id} failed: ${String(error)}`, 'warn');
                }
              }
              if (!rounds.keeps(round, id)) {
                return;
              }
              discoveredStates.set(id, entries);
              // Known only now: a question during the scan would be answered without them.
              // With found repositories the vault never appears as
              // "not a repository" — the panel shows the entries.
              if (entries.length > 0) {
                states.delete(id);
              } else {
                states.set(id, own);
              }
            } else if (rounds.keeps(round, id)) {
              states.set(id, own);
              discovered.delete(id);
              discoveredStates.delete(id);
            }
          } catch (error) {
            ctx.log(`status of vault ${id} failed: ${String(error)}`, 'warn');
            if (rounds.keeps(round, id)) {
              states.set(id, { vaultId: id, state: 'not-a-repo', detail: error instanceof Error ? error.message : String(error) });
              discoveredStates.delete(id);
            }
          }
        }),
      );
      // The vaults of now: one may have been registered while git was asked.
      const list = listStates(await ctx.vault.listVaults());
      ctx.ipc.emit('status-updated', list);
      return list;
    };

    let timer: ReturnType<typeof setTimeout> | null = null;
    let pendingAll = false;
    const pendingVaults = new Set<string>();
    const scheduleRefresh = (vaultId?: string): void => {
      if (vaultId === undefined) {
        pendingAll = true;
      } else {
        pendingVaults.add(vaultId);
      }
      if (timer !== null) {
        clearTimeout(timer);
      }
      timer = setTimeout(() => {
        timer = null;
        const all = pendingAll || pendingVaults.size !== 1;
        const [single] = [...pendingVaults];
        pendingAll = false;
        pendingVaults.clear();
        void refreshNow(all ? undefined : single).catch(() => undefined);
      }, REFRESH_DEBOUNCE_MS);
    };

    ctx.app.onWillQuit(() => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      for (const controller of running.values()) {
        controller.abort();
      }
      stop?.();
    });

    ctx.save.onNoteSaved((event) => {
      scheduleRefresh(event.vaultId);
    });

    ctx.vault.onChanged((event) => {
      // A round without a path can be a registry change or a folder that
      // became a repository in the meantime: look again where the vault
      // sits, and scan again for repositories below it. A rename may have
      // moved a folder that holds one (D-161 review): its vault scans again.
      // The states last known stay until that round replaces them.
      if (event.path === undefined || (event.kind === 'rename' && event.vaultId !== undefined)) {
        rounds.forget();
        if (event.vaultId === undefined) {
          located.clear();
          discovered.clear();
        } else {
          located.delete(event.vaultId);
          discovered.delete(event.vaultId);
        }
      }
      scheduleRefresh(event.vaultId);
    });

    /**
     * Which files differ between two commits -- what a checkout or a
     * pull rewrote on disk, for the announcement round.
     */
    const announceBetween = async (repo: Repo, from: string, to: string): Promise<void> => {
      if (from === to) {
        return;
      }
      try {
        const out = await git.run(
          repo.root,
          ['diff', '--name-status', '-z', '--no-renames', '--no-relative', from, to],
          { readOnly: true },
        );
        const { changed, deleted } = parseNameStatus(out);
        await rewritten.files(repo.root, changed, deleted);
      } catch {
        await rewritten.folder(repo.root);
      }
    };

    const headOf = (repo: Repo): Promise<string> =>
      git
        .run(repo.root, ['rev-parse', '--verify', '--quiet', 'HEAD'], { readOnly: true })
        .then((out) => out.trim())
        .catch(() => '');

    /** Runs a command the user can cancel; one at a time per repository (the panel's repo key). */
    const cancellable = async <T>(key: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
      if (running.has(key)) {
        throw new Error('Another Git command is still running for this repository.');
      }
      const controller = new AbortController();
      running.set(key, controller);
      try {
        return await work(controller.signal);
      } finally {
        running.delete(key);
      }
    };

    /** The options of a command that rewrites files: refused in its own turn when a tab there is unsaved. */
    const unlessUnsaved = (folder: string, paths?: readonly string[]): { before: () => Promise<void> } => ({
      before: () => refuseUnsaved(ctx, folder, paths),
    });

    /** The same for a command that brings `incoming` in; files git does not track are not replaced either. */
    const unlessInTheWay = (repo: Repo, incoming: () => Promise<Incoming>): { before: () => Promise<void> } => ({
      before: async () => {
        await refuseUnsaved(ctx, repo.root);
        await refuseInTheWay(ctx, git, repo.root, await incoming());
      },
    });

    /** What joining `commit` with the current branch brings, asked beside the repository's queue. */
    const joining = async (repo: Repo, commit: string): Promise<Incoming> => {
      const since = await git.run(repo.root, ['merge-base', 'HEAD', commit], { readOnly: true }, `${repo.root}\0in-the-way`).catch(() => '');
      return { commit, since: since.trim() === '' ? null : since.trim() };
    };

    // -- queries -----------------------------------------------------------

    ctx.ipc.handle('status', async (payload) => {
      const request = payload as { refresh?: unknown; relocate?: unknown } | null;
      const refresh = request?.refresh === true;
      if (request?.relocate === true) {
        rounds.forget();
        located.clear();
        discovered.clear();
      }
      const vaults = await ctx.vault.listVaults();
      if (refresh || vaults.some(({ id }) => !states.has(id) && !discoveredStates.has(id))) {
        return refreshNow();
      }
      return listStates(vaults);
    });

    const branchesOf = async (payload: unknown): Promise<GitBranch[]> => {
      const repo = await repoOf(vaultIdOf(payload), stringOf(payload, 'subPath'));
      const out = await git.run(
        repo.root,
        ['for-each-ref', `--format=${BRANCH_FORMAT}`, 'refs/heads', 'refs/remotes'],
        { readOnly: true },
      );
      return parseBranches(out);
    };
    ctx.ipc.handle('branches', branchesOf);

    /** Opens the folder a branch is checked out in. The window names the branch; where it lies is asked of git again. */
    ctx.ipc.handle('openBranchFolder', async (payload): Promise<void> => {
      const name = stringOf(payload, 'name');
      const branch = (await branchesOf(payload)).find((one) => !one.remote && one.name === name);
      if (!(await openFolder(branch?.folder))) {
        throw new Error(ctx.i18n.t('git.main.no_branch_folder', { name }));
      }
    });

    /** Commits HEAD has that no remote has: what a push would send. */
    const unpushedIds = async (repo: Repo, upstream: string | null): Promise<Set<string>> => {
      try {
        let args: string[];
        if (upstream !== null) {
          args = ['rev-list', `${upstream}..HEAD`];
        } else {
          // Never published: everything counts, but only if there is a remote at all.
          const remotes = await git.run(repo.root, ['remote'], { readOnly: true });
          if (remotes.trim() === '') {
            return new Set();
          }
          args = ['rev-list', 'HEAD', '--not', '--remotes'];
        }
        const out = await git.run(repo.root, args, { readOnly: true });
        return new Set(out.split(/\r?\n/).filter((l) => l !== ''));
      } catch {
        return new Set();
      }
    };

    ctx.ipc.handle('log', async (payload): Promise<GitLogEntry[]> => {
      const vaultId = vaultIdOf(payload);
      const subPath = stringOf(payload, 'subPath');
      const repo = await repoOf(vaultId, subPath);
      if ((await headOf(repo)) === '') {
        return []; // a repository without commits has no log
      }
      const out = await git.run(
        repo.root,
        ['log', '-n', String(LOG_LIMIT), `--pretty=format:${LOG_FORMAT}`],
        { readOnly: true },
      );
      const known =
        subPath === ''
          ? states.get(vaultId)
          : (discoveredStates.get(vaultId) ?? []).find((s) => s.state === 'ok' && s.subPath === subPath);
      const unpushed = await unpushedIds(repo, known?.state === 'ok' ? known.status.upstream : null);
      return parseLog(out).map((entry) =>
        entry.id !== undefined && unpushed.has(entry.id) ? { ...entry, unpushed: true } : entry,
      );
    });

    /** The commits that changed one file, newest first (renames end the list). */
    ctx.ipc.handle('fileLog', async (payload): Promise<GitLogEntry[]> => {
      const subPath = stringOf(payload, 'subPath');
      const repo = await repoOf(vaultIdOf(payload), subPath);
      const path = stringOf(payload, 'path');
      if (path === '') {
        throw new Error('No file given.');
      }
      if ((await headOf(repo)) === '') {
        return [];
      }
      const out = await git.run(
        repo.root,
        [
          'log',
          '-n',
          String(FILE_LOG_LIMIT),
          `--pretty=format:${LOG_FORMAT}`,
          '--',
          toRepoPath(intoRepoPath(path, subPath), repo.prefix),
        ],
        { readOnly: true },
      );
      return parseLog(out);
    });

    /** What one commit did to one file, as git's unified diff (the panel parses it). */
    ctx.ipc.handle('filePatch', async (payload): Promise<string> => {
      const subPath = stringOf(payload, 'subPath');
      const repo = await repoOf(vaultIdOf(payload), subPath);
      const path = stringOf(payload, 'path');
      const hash = stringOf(payload, 'hash');
      if (path === '' || !isCommitId(hash)) {
        throw new Error('No file or commit given.');
      }
      return git.run(repo.root, [
        'show',
        '--format=',
        '--no-color',
        '--no-ext-diff',
        '--unified=3',
        hash,
        '--',
        toRepoPath(intoRepoPath(path, subPath), repo.prefix),
      ], { readOnly: true });
    });

    /** The message of the last commit -- what "Amend" starts from. */
    ctx.ipc.handle('headMessage', async (payload): Promise<string> => {
      const repo = await repoOf(vaultIdOf(payload), stringOf(payload, 'subPath'));
      if ((await headOf(repo)) === '') {
        return '';
      }
      return (await git.run(repo.root, ['log', '-1', '--format=%B'], { readOnly: true })).trim();
    });

    /**
     * One side of a comparison: the file in the last commit (`head`), in
     * the index (`index`) or on disk (`worktree`). `content: null` = the
     * file does not exist there; `binary` = not text, no diff.
     */
    ctx.ipc.handle('fileAt', async (payload) => {
      const vaultId = vaultIdOf(payload);
      const subPath = stringOf(payload, 'subPath');
      const request = payload as { path?: unknown; rev?: unknown };
      const path = typeof request.path === 'string' ? request.path : '';
      if (path === '') {
        throw new Error('No file given.');
      }
      let content: string | null;
      if (request.rev === 'worktree') {
        content = await ctx.vault.read(path, { vaultId }).catch(() => null);
      } else {
        const repo = await repoOf(vaultId, subPath);
        const rev = request.rev;
        // 'head' = the last commit, a hex id = that commit, anything else = the index.
        const treeish = rev === 'head' ? 'HEAD' : typeof rev === 'string' && isCommitId(rev) ? rev : '';
        const spec = `${treeish}:${toRepoPath(intoRepoPath(path, subPath), repo.prefix)}`;
        content = await git.run(repo.root, ['show', spec], { readOnly: true }).catch(() => null);
      }
      if (content !== null && content.includes('\0')) {
        return { content: null, binary: true };
      }
      return { content: content === null ? null : content.replace(/\r\n/g, '\n'), binary: false };
    });

    // -- index -------------------------------------------------------------

    /** Which of the files in conflict (among `paths`, else all) still hold markers: asked about before they are staged. */
    ctx.ipc.handle('conflictMarkers', async (payload): Promise<string[]> => {
      return filesWithMarkers(git, await repoOf(vaultIdOf(payload), stringOf(payload, 'subPath')), pathsOf(payload));
    });

    /**
     * Stages files. A file in conflict that still holds markers is refused unless `allowMarkers` says that the owner
     * was asked: git takes staging for "settled". In a managed vault only files in conflict can be staged, so that a
     * merge begun here can be finished here.
     */
    ctx.ipc.handle('stage', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const paths = pathsOf(payload);
      if (paths.length === 0) {
        refuseIfManaged(vaultId);
      }
      const managed = ctx.vault.managedBy(vaultId) !== null;
      const repo = await repoOf(vaultId);
      if (managed) {
        const open = new Set(await conflictedFiles(git, repo, paths));
        if (!paths.every((path) => open.has(path))) {
          refuseIfManaged(vaultId);
        }
      }
      if ((payload as { allowMarkers?: unknown }).allowMarkers !== true) {
        const left = await filesWithMarkers(git, repo, paths);
        if (left.length > 0) {
          throw new Error(ctx.i18n.t('git.main.markers_left', { count: left.length, path: left[0] }));
        }
      }
      // `-A` so a deleted file is staged as a deletion; no paths = the vault.
      for (const call of stageCalls(paths)) {
        await git.run(repo.cwd, call.args, { pathspecMagic: call.pathspecMagic }, repo.root);
      }
      return refreshNow(vaultId);
    });

    ctx.ipc.handle('unstage', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const paths = pathsOf(payload);
      const targets = paths.length > 0 ? paths : ['.'];
      if ((await headOf(repo)) === '') {
        // No commit to restore from yet: take the files out of the index.
        await git.run(repo.cwd, ['rm', '--cached', '-r', '-q', '--', ...targets], {}, repo.root);
      } else {
        await git.run(repo.cwd, ['restore', '--staged', '--', ...targets], {}, repo.root);
      }
      return refreshNow(vaultId);
    });

    /** Every file about to be replaced is kept first, a version of a note, any other in the recycle bin; else nothing is discarded. */
    const keepBeforeDiscard = async (folder: string, vaultId: string, paths: readonly string[]): Promise<void> => {
      await refuseUnsaved(ctx, folder, paths);
      for (const path of paths) {
        if (!(await ctx.vault.keepVersion(path, { vaultId }))) {
          throw new Error(ctx.i18n.t('git.main.no_version', { path }));
        }
      }
    };

    /**
     * Throws away working-tree changes: a tracked file goes back to its
     * staged (or committed) content, an untracked one to the recycle bin
     * over the app's own delete path.
     */
    ctx.ipc.handle('discard', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      refuseIfManaged(vaultId);
      const repo = await repoOf(vaultId);
      const paths = pathsOf(payload);
      const state = await computeState(vaultId);
      const untracked = new Set(
        state.state === 'ok' ? state.status.unstaged.filter((c) => c.kind === 'untracked').map((c) => c.path) : [],
      );
      const tracked = paths.filter((p) => !untracked.has(p));
      const unknown = paths.filter((p) => untracked.has(p));
      // Status lists every untracked file by itself; only a repository of its own comes as a folder.
      const nested = unknown.find((p) => p.endsWith('/'));
      if (nested !== undefined) {
        throw new Error(ctx.i18n.t('git.main.nested_repository', { path: nested }));
      }
      await refuseUnsaved(ctx, repo.cwd, paths);
      for (const path of unknown) {
        if (!(await ctx.vault.delete(path, { vaultId, binOnly: true }))) {
          throw new Error(ctx.i18n.t('git.main.no_version', { path }));
        }
      }
      if (tracked.length > 0) {
        await git.run(repo.cwd, ['restore', '--worktree', '--', ...tracked], { before: () => keepBeforeDiscard(repo.cwd, vaultId, tracked) }, repo.root);
        await rewritten.files(repo.cwd, tracked);
      }
      return refreshNow(vaultId);
    });

    /** Sends the branch after a commit, which stays created when that fails; the error says so. */
    const pushCommitted = async (vaultId: string, repo: Repo): Promise<void> => {
      try {
        const pushArgs = await pushArguments(vaultId, repo);
        await cancellable(vaultId, (signal) => git.run(repo.root, pushArgs, { signal }));
      } catch (error) {
        await refreshNow(vaultId).catch(() => undefined);
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`The commit was created, but pushing it failed: ${reason}`);
      }
    };

    /**
     * Goes on with a rebase whose conflicts are settled: the stopped commit is made (with `message`, else its own) and
     * the rest is replayed. Stopping again on conflicts is no failure, as with a merge.
     */
    const continueRebase = async (repo: Repo, status: GitStatus, message: string): Promise<void> => {
      if (status.conflicts.length > 0) {
        throw new Error(ctx.i18n.t('git.main.rebase_conflicts'));
      }
      const before = await headOf(repo);
      if (message.trim() !== '' && (await git.run(repo.root, ['diff', '--cached', '--name-only'], { readOnly: true })) !== '') {
        // Asked here too: refused only after it, the commit would be made and the rebase still stand.
        await git.run(repo.root, ['commit', '-F', '-'], { input: message, ...unlessUnsaved(repo.root) });
      }
      try {
        await git.run(repo.root, REBASE_CONTINUE, unlessUnsaved(repo.root));
      } catch (error) {
        if (error instanceof UnsavedTabsError) {
          throw error;
        }
        await rewritten.folder(repo.root);
        const open = await git.run(repo.root, ['ls-files', '--unmerged'], { readOnly: true }).catch(() => '');
        if (open === '') {
          throw error;
        }
        return;
      }
      await announceBetween(repo, before, await headOf(repo));
    };

    /** A remote branch known here that holds the last commit, whether or not this branch follows it; null: nobody has it. */
    const remoteBranchWithHead = async (repo: Repo): Promise<string | null> => {
      const refs = await git.run(repo.root, ['for-each-ref', '--contains', 'HEAD', '--format=%(refname:lstrip=2)', 'refs/remotes'], { readOnly: true });
      // A remote's HEAD only points at one of its branches, which is listed itself.
      return refs.split(/\r?\n/).find((ref) => ref !== '' && !ref.endsWith('/HEAD')) ?? null;
    };

    /**
     * `commit`: the staged changes with `message`. During a merge an empty
     * message keeps git's own (`MERGE_MSG`); `amend` rewrites the last
     * commit (an empty message keeps its text); during a rebase it goes on with it; `push` sends the branch
     * right after. A commit whose push failed stays created -- the error
     * says so. In a managed vault only the commit that ends a merge or a
     * rebase is made, and never pushed: merging is allowed there, and it
     * could not be finished otherwise.
     */
    ctx.ipc.handle('commit', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const request = payload as { message?: unknown; amend?: unknown; push?: unknown };
      const managed = ctx.vault.managedBy(vaultId) !== null;
      if (managed && (request.amend === true || request.push === true)) {
        refuseIfManaged(vaultId);
      }
      if (managed) {
        const at = await locate(vaultId);
        if (at.kind !== 'repo' || (await readOperation(at.repo.gitDir)) === null) {
          refuseIfManaged(vaultId);
        }
      }
      const repo = await repoOf(vaultId);
      const message = typeof request.message === 'string' ? request.message : '';
      const amend = request.amend === true;
      const state = await computeState(vaultId);
      if (state.state !== 'ok') {
        throw new Error('This folder is not a Git repository.');
      }
      if (state.status.conflicts.length === 0 && state.conflictsOutside.length > 0) {
        const files = state.conflictsOutside;
        throw new Error(ctx.i18n.t('git.conflicts_outside', { count: files.length, files: files.join(', ') }));
      }
      if (state.operation?.kind === 'rebase') {
        if (amend) {
          throw new Error(ctx.i18n.t('git.main.rebase_first'));
        }
        await continueRebase(repo, state.status, message);
        if ((await readOperation(repo.gitDir)) !== null) {
          return refreshNow(vaultId); // stopped at the next commit's conflicts: nothing to push yet
        }
        if (request.push === true) {
          await pushCommitted(vaultId, repo);
        }
        return refreshNow(vaultId);
      }
      const merging = state.operation !== null;
      if (merging && state.status.conflicts.length > 0) {
        throw new Error('Resolve all merge conflicts before completing the merge.');
      }
      if (merging && amend) {
        throw new Error('A merge in progress cannot be amended. Complete or abort it first.');
      }
      const onUpstream = state.status.ahead === 0 ? state.status.upstream : null;
      const publishedOn = amend ? (onUpstream ?? (await remoteBranchWithHead(repo))) : null;
      if (publishedOn !== null) {
        throw new Error(`The last commit is already on ${publishedOn}. Amending it would rewrite published history, and Drey never force-pushes.`);
      }
      const args = ['commit', ...(amend ? ['--amend'] : [])];
      if (message.trim() === '') {
        if (!merging && !amend) {
          throw new Error('Enter a commit message.');
        }
        await git.run(repo.root, [...args, '--no-edit']);
      } else {
        await git.run(repo.root, [...args, '-F', '-'], { input: message });
      }
      if (request.push === true) {
        await pushCommitted(vaultId, repo);
      }
      return refreshNow(vaultId);
    });

    // -- branches ----------------------------------------------------------

    ctx.ipc.handle('checkout', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const request = payload as { name?: unknown; remote?: unknown };
      const name = typeof request.name === 'string' ? request.name : '';
      if (!isPlausibleBranchName(name)) {
        throw new Error(`Not a valid branch name: ${name}`);
      }
      const before = await headOf(repo);
      // A remote branch gets a local one tracking it (`origin/x` -> `x`).
      const args = request.remote === true ? ['switch', '--no-overwrite-ignore', '--track', name] : ['switch', '--no-overwrite-ignore', name];
      await git.run(repo.root, args, unlessUnsaved(repo.root)).catch((error: unknown) => {
        const inTheWay = overwrittenBySwitch(error);
        throw inTheWay === null ? error : new Error(ctx.i18n.t(inTheWay.untracked ? 'git.main.switch_refused_untracked' : 'git.main.switch_refused', { count: inTheWay.count, path: inTheWay.path, name }));
      });
      await announceBetween(repo, before, await headOf(repo));
      return refreshNow(vaultId);
    });

    ctx.ipc.handle('createBranch', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const name = (payload as { name?: unknown }).name;
      if (typeof name !== 'string' || !isPlausibleBranchName(name)) {
        throw new Error(`Not a valid branch name: ${String(name)}`);
      }
      await git.run(repo.root, ['switch', '-c', name]);
      return refreshNow(vaultId);
    });

    // -- remote ------------------------------------------------------------

    ctx.ipc.handle('fetch', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      await cancellable(vaultId, (signal) => git.run(repo.root, ['fetch', '--prune'], { signal }));
      return refreshNow(vaultId);
    });

    ctx.ipc.handle('pull', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      refuseIfManaged(vaultId);
      const repo = await repoOf(vaultId);
      const before = await headOf(repo);
      // Fetched first: what the pull would write is only known then.
      await cancellable(vaultId, (signal) => git.run(repo.root, ['fetch'], { signal }));
      const upstream = await git.run(repo.root, ['rev-parse', '--verify', '--quiet', '@{upstream}^{commit}'], { readOnly: true }).then((out) => out.trim(), () => '');
      const rebases = await pullRebases(git, repo.root);
      const pull = await pullArguments(git, repo.root, upstream, rebases);
      // Without an upstream git says itself what is missing.
      const guard = upstream === '' ? unlessUnsaved(repo.root) : unlessInTheWay(repo, async () => (rebases ? { commit: upstream, since: null } : joining(repo, upstream)));
      try {
        await cancellable(vaultId, (signal) => git.run(repo.root, pull, { signal, ...guard }));
      } catch (error) {
        if (error instanceof RefusedError) {
          throw error;
        }
        // A pull that stopped half-way (a merge conflict) has rewritten
        // files all the same: re-read the vault, then report the failure.
        await rewritten.folder(repo.root);
        await refreshNow(vaultId).catch(() => undefined);
        throw error;
      }
      await announceBetween(repo, before, await headOf(repo));
      return refreshNow(vaultId);
    });

    /** The `git push` arguments for the vault's branch (a new branch is published with `-u`). */
    const pushArguments = async (vaultId: string, repo: Repo): Promise<string[]> => {
      const state = await computeState(vaultId);
      if (state.state !== 'ok') {
        throw new Error('This folder is not a Git repository.');
      }
      const { branch, upstream } = state.status;
      if (upstream !== null) {
        return ['push'];
      }
      if (branch === null) {
        throw new Error('HEAD is detached: switch to a branch before pushing.');
      }
      const remotes = (await git.run(repo.root, ['remote'], { readOnly: true }))
        .split(/\r?\n/)
        .filter((r) => r !== '');
      if (remotes.length === 0) {
        throw new Error('This repository has no remote to push to.');
      }
      return ['push', '-u', remotes.includes('origin') ? 'origin' : remotes[0], branch];
    };

    ctx.ipc.handle('push', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      refuseIfManaged(vaultId);
      const repo = await repoOf(vaultId);
      const args = await pushArguments(vaultId, repo);
      await cancellable(vaultId, (signal) => git.run(repo.root, args, { signal }));
      return refreshNow(vaultId);
    });

    // -- merge (ADR-0065) ---------------------------------------

    /** True while the repository has a merge in progress. */
    const mergeInProgress = async (repo: Repo): Promise<boolean> => (await readOperation(repo.gitDir)) !== null;

    /**
     * Merges `name` into the current branch. A merge that stops on
     * conflicts is not a failure here: the panel shows the merge state and
     * the conflicted files, which are resolved and staged, then the merge
     * is completed with a commit.
     */
    ctx.ipc.handle('merge', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const name = stringOf(payload, 'name');
      if (!isPlausibleBranchName(name)) {
        throw new Error(`Not a valid branch name: ${name}`);
      }
      const before = await headOf(repo);
      try {
        await git.run(repo.root, ['merge', '--no-edit', '--no-overwrite-ignore', name], unlessInTheWay(repo, () => joining(repo, name)));
      } catch (error) {
        if (error instanceof RefusedError || !(await mergeInProgress(repo))) {
          throw error;
        }
        // Stopped on conflicts: git has written the markers into the files.
        await rewritten.folder(repo.root);
        return refreshNow(vaultId);
      }
      await announceBetween(repo, before, await headOf(repo));
      return refreshNow(vaultId);
    });

    /** Aborts the merge or the rebase in progress. */
    ctx.ipc.handle('mergeAbort', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const kind = (await readOperation(repo.gitDir))?.kind ?? 'merge';
      await git.run(repo.root, [kind, '--abort'], unlessUnsaved(repo.root));
      await rewritten.folder(repo.root);
      return refreshNow(vaultId);
    });

    /**
     * Settles one conflicted file with the owner's own version (`ours`) or
     * the incoming one (`theirs`) and stages it. When that side
     * deleted the file, the file is removed instead.
     */
    ctx.ipc.handle('resolve', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const path = stringOf(payload, 'path');
      const side = stringOf(payload, 'side');
      if (path === '' || (side !== 'ours' && side !== 'theirs')) {
        throw new Error('No file or side given.');
      }
      const unsavedPath = unlessUnsaved(repo.cwd, [path]);
      // Asked of the index: a checkout that merely failed must never lead to a removal.
      const sides = await sidesWithFile(git, repo, path, unsavedPath.before);
      if (sides === null) {
        throw new Error(ctx.i18n.t('git.main.no_conflict', { path }));
      }
      const gitSide = gitSideOf(side, await readOperation(repo.gitDir));
      if (sides.has(gitSide)) {
        await git.run(repo.cwd, ['checkout', `--${gitSide}`, '--', path], unsavedPath, repo.root);
        await git.run(repo.cwd, ['add', '--', path], {}, repo.root);
        await rewritten.files(repo.cwd, [path]);
      } else {
        await git.run(repo.cwd, ['rm', '-f', '--quiet', '--', path], unsavedPath, repo.root);
        await rewritten.files(repo.cwd, [], [path]);
      }
      return refreshNow(vaultId);
    });

    // -- stash ---------------------------------------------------------------

    ctx.ipc.handle('stashList', async (payload): Promise<GitStash[]> => {
      const repo = await repoOf(vaultIdOf(payload), stringOf(payload, 'subPath'));
      const out = await git.run(repo.root, ['stash', 'list', `--format=${STASH_FORMAT}`], { readOnly: true });
      return parseStashList(out);
    });

    /** Puts the vault's changes (untracked files included) away and restores a clean tree. */
    ctx.ipc.handle('stashPush', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const note = stringOf(payload, 'message').trim();
      const state = await computeState(vaultId);
      if (state.state !== 'ok' || state.status.staged.length + state.status.unstaged.length === 0) {
        throw new Error('There is nothing to stash.');
      }
      const stash = stashPushCall(note);
      await git.run(repo.cwd, stash.args, { pathspecMagic: stash.pathspecMagic, ...unlessUnsaved(repo.cwd) }, repo.root);
      await rewritten.folder(repo.cwd);
      return refreshNow(vaultId);
    });

    /** The place of a stash in the list as it is now, or a refusal: another program removed it. */
    const placeOf = async (repo: Repo, id: string): Promise<string> => {
      const place = await stashPlace(git, repo.root, id);
      if (place === null) {
        throw new Error(ctx.i18n.t('git.main.stash_gone'));
      }
      return place;
    };

    /** Applies a stash and drops it; it stays when applying it stops at a conflict. */
    ctx.ipc.handle('stashPop', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      const id = stashIdOf(payload);
      await placeOf(repo, id);
      try {
        await git.run(repo.root, ['stash', 'apply', id], unlessInTheWay(repo, () => Promise.resolve({ commit: id, since: `${id}^1` })));
      } catch (error) {
        if (error instanceof RefusedError) {
          throw error;
        }
        await rewritten.folder(repo.root);
        await refreshNow(vaultId).catch(() => undefined);
        throw error;
      }
      await rewritten.folder(repo.root);
      const place = await stashPlace(git, repo.root, id);
      if (place !== null) {
        await git.run(repo.root, ['stash', 'drop', place]);
      }
      return refreshNow(vaultId);
    });

    ctx.ipc.handle('stashDrop', async (payload) => {
      refuseDiscovered(payload);
      const vaultId = vaultIdOf(payload);
      const repo = await repoOf(vaultId);
      await git.run(repo.root, ['stash', 'drop', await placeOf(repo, stashIdOf(payload))]);
      return refreshNow(vaultId);
    });

    ctx.ipc.handle('cancel', (payload) => {
      const controller = running.get(vaultIdOf(payload));
      controller?.abort();
      return controller !== undefined;
    });

    /**
     * One click on the panel's add button for a repository the scan found
     * under a parent vault (T-0045): the SDK's composed registration
     * round — the refresh that follows makes the panel drop the
     * discovered twin and show the vault's own entry.
     */
    ctx.ipc.handle('registerVault', async (payload) => {
      const path = stringOf(payload, 'path');
      if (path === '') {
        throw new Error('No folder given.');
      }
      // The window names a repository the scan showed; no other folder becomes a vault this way.
      const found = [...discoveredStates.values()].flat().some((state) => state.state === 'ok' && sameFolder(state.root, path));
      if (!found) {
        throw new Error(ctx.i18n.t('git.main.not_found', { path }));
      }
      return ctx.vault.register(path);
    });

    /** Settings changed the executable: look for git (and the repositories) again. */
    ctx.ipc.handle('configChanged', async () => {
      gitPath = ((await ctx.config.get<string>('gitPath')) ?? '').trim();
      rounds.forget();
      located.clear();
      discovered.clear();
      return refreshNow();
    });

    // The repositories of these folders a build pipeline can belong to: one without a remote has none.
    stop = startPipeline(ctx, async (vaultIds) => {
      const vaults = (await ctx.vault.listVaults()).filter(({ id, exists }) => exists && vaultIds.includes(id));
      const found = await Promise.all(
        vaults.map(async ({ id: vaultId, name }) => {
          const own = await locate(vaultId);
          if (own.kind === 'repo') {
            return [{ vaultId, name, repo: own.repo }];
          }
          if (own.kind === 'none' && !discovered.has(vaultId)) {
            await refreshNow(vaultId);
          }
          const below = await Promise.all((discovered.get(vaultId) ?? []).map(({ subPath }) => repoOf(vaultId, subPath).catch(() => null)));
          return below.flatMap((repo) => (repo === null ? [] : [{ vaultId, name: repo.subPath, repo }]));
        }),
      );
      const repos = found.flat().filter(({ repo }, at, all) => all.findIndex((one) => sameFolder(one.repo.root, repo.root)) === at);
      const reachable = await Promise.all(repos.map(({ repo }) => hasRemote(repo, null).catch(() => false)));
      return repos.filter((_, at) => reachable[at]).map(({ vaultId, name, repo }) => ({ vaultId, name, root: repo.root, subPath: repo.subPath }));
    });

    ctx.log('activated');
    // No status run here: activation must not block on git. The refresh
    // round after activation and the panel's first `status` call start it.
  },

  deactivate() {
    stop?.();
    stop = null;
  },
};

export default plugin;
