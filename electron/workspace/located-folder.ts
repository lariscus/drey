import { dialog } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { i18n } from '../../shared/i18n';
import type { WorkspaceSourceView } from '../../shared/ipc/workspace';
import { refocusRenderer } from '../focus';
import { remoteUrls } from './local-git-state';
import { MoreOpenError } from './relocation';
import { sameRepositoryUrl } from './workspace-git';

/** The notes of a vault that Drey keeps earlier versions of, vault-relative. */
export type KnownNotes = (vaultId: string) => Promise<readonly string[]>;

/** Why the folder the owner shows for a source that is gone is not taken for that source without a question. */
export interface Otherness {
  /** Its repository has another address, too few of the known notes are in it, or there is nothing to compare it by. */
  readonly why: 'address' | 'notes' | 'unknown';
  /** It may be the source all the same: only the owner knows. */
  readonly maybeSame: boolean;
}

/** Names many folders have: they tell no folder from another. */
const COMMON_NOTE = /^(?:readme|index|claude|agents)\.md$/i;
/** The share of the known notes that has to be there: some are renamed or deleted since. */
const CLEAR_SHARE = 0.5;

/**
 * Null when the folder is clearly the source. A repository is known by its address, any other folder by the notes Drey
 * keeps earlier versions of.
 */
export async function othernessOf(source: Pick<WorkspaceSourceView, 'url' | 'vaultId'>, folder: string, knownNotes: KnownNotes): Promise<Otherness | null> {
  const urls = source.url === undefined ? [] : remoteUrls(folder);
  if (urls?.some((url) => sameRepositoryUrl(url, source.url!)) === true) {
    return null;
  }
  const known = (await knownNotes(source.vaultId)).filter((note) => !COMMON_NOTE.test(path.posix.basename(note)));
  const there = known.filter((note) => fs.existsSync(path.join(folder, note))).length;
  const maybeSame = known.length === 0 || there > 0;
  if (urls === null || urls.length > 0) {
    return { why: 'address', maybeSame };
  }
  if (known.length === 0) {
    return { why: 'unknown', maybeSame };
  }
  return there / known.length >= CLEAR_SHARE ? null : { why: 'notes', maybeSame };
}

export type Taken = 'same' | 'another' | null;

/** What the owner takes the folder for; null changes nothing. `another`: whether it may be used as a folder of its own. */
export async function askWhichFolder(name: string, folder: string, { why, maybeSame }: Otherness, another = true): Promise<Taken> {
  const choices: readonly Taken[] = [...(maybeSame ? (['same'] as const) : []), ...(another ? (['another'] as const) : []), null];
  const label = { same: 'workspace.locate.other_same', another: 'workspace.locate.other_use' } as const;
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: choices.map((choice) => i18n.t(choice === null ? 'workspace.cancel' : label[choice])),
    defaultId: choices.length - 1,
    cancelId: choices.length - 1,
    noLink: true,
    message: i18n.t('workspace.locate.other', { folder: path.basename(folder), name }),
    detail: `${i18n.t(`workspace.locate.other_${why}`, { name })} ${i18n.t('workspace.locate.other_detail')}`,
  });
  refocusRenderer();
  return choices[response] ?? null;
}

async function say(message: string, detail: string): Promise<void> {
  await dialog.showMessageBox({ type: 'warning', buttons: [i18n.t('common.ok')], message, detail });
  refocusRenderer();
}

/** The folder shown as a workspace's main folder does not hold it. */
export const sayNotMain = (name: string, folder: string): Promise<void> =>
  say(i18n.t('workspace.locate.not_main', { folder: path.basename(folder), name }), i18n.t('workspace.locate.not_main_detail'));

/** Nothing was changed, and why. */
export const sayRefused = (name: string, error: unknown): Promise<void> => say(i18n.t('workspace.locate.refused', { name }), refusalOf(error));

export function refusalOf(error: unknown): string {
  return error instanceof MoreOpenError ? i18n.t('workspace.locate.more_open', { name: error.source, workspace: error.workspace }) : error instanceof Error ? error.message : String(error);
}
