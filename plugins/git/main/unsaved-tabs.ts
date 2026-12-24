import { realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { MainPluginContext } from '../../../shared/plugin-api';

export interface UnsavedTabsContext {
  readonly vault: Pick<MainPluginContext['vault'], 'unsavedTabs' | 'listVaults'>;
  readonly i18n: Pick<MainPluginContext['i18n'], 't'>;
}

/** A refusal of {@link refuseUnsaved}: git did not run, so a caller must not take it for a failed command. */
/** Refused by Drey before git ran, so nothing changed. */
export class RefusedError extends Error {}

export class UnsavedTabsError extends RefusedError {}

/**
 * The folder as the file system names it, so a vault reached over a link, a drive letter of its own or a short Windows
 * name compares with git's own paths. A command may just have taken the folder away: the nearest one that stands decides.
 */
export async function realFolder(folder: string): Promise<string> {
  const own = resolve(folder);
  for (let at = own; ; at = dirname(at)) {
    const real = await realpath(at).catch(() => null);
    if (real !== null) {
      return join(real, relative(at, own));
    }
    if (dirname(at) === at) {
      return own;
    }
  }
}

/** Whether `file` is `target` or lies below it (`relative` ignores the case on Windows). */
function covers(target: string, file: string): boolean {
  const rest = relative(target, file);
  return rest === '' || (!isAbsolute(rest) && rest !== '..' && !/^\.\.[\\/]/.test(rest));
}

/**
 * Refuses a command that rewrites files while an open tab has unsaved text of one of them: git writes past the
 * guarded save, so the typed text and the file would part without a question. Asked where the command runs, right
 * before it, of the tabs of every vault and of files opened from elsewhere, since both can lie in one repository. `paths` narrows the check to
 * some files or folders of `folder`; without them it covers all of it. No answer from the window refuses too.
 */
export async function refuseUnsaved(ctx: UnsavedTabsContext, folder: string, paths: readonly string[] = ['.']): Promise<void> {
  const tabs = await ctx.vault.unsavedTabs();
  if (tabs === null) {
    throw new UnsavedTabsError(ctx.i18n.t('git.main.tabs_unknown'));
  }
  if (tabs.length === 0) {
    return;
  }
  const root = await realFolder(folder);
  const targets = paths.map((path) => resolve(root, path));
  const vaults = new Map((await ctx.vault.listVaults()).map((vault) => [vault.id, vault.path]));
  const hit: string[] = [];
  for (const tab of tabs) {
    const vault = tab.vaultId === null ? dirname(tab.path) : vaults.get(tab.vaultId);
    if (vault === undefined) {
      continue; // a tab without a file in a vault
    }
    const file = join(await realFolder(vault), tab.vaultId === null ? basename(tab.path) : tab.path);
    if (targets.some((target) => covers(target, file))) {
      hit.push(tab.path);
    }
  }
  if (hit.length > 0) {
    throw new UnsavedTabsError(ctx.i18n.t('git.main.unsaved_tabs', { count: hit.length, path: hit[0] }));
  }
}
