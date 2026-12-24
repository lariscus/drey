/**
 * What the read point says of a file opened from outside the open workspace's folders (Explorer, a plain folder): it
 * may lie in a folder of another workspace. It is judged by the lists of every registered workspace that holds it, by
 * the path it was opened with and by where it really lies, and the strict answer wins. Lists that cannot be read close
 * what they may hold; a file no workspace holds is judged by its name alone.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { hasOtherNames } from '../../packages/workspace/src/deny/linked-file';
import { relativeInside } from '../../packages/workspace/src/pia-places';
import { workspacesUnread } from '../../packages/workspace/src/registered';
import type { AttachmentRefusal } from '../../shared/conversation';
import { deniedPath } from '../../shared/read-deny';
import { vaultAccessOf, type AccessWorkspace } from '../../shared/vault-tools';
import { closedFor, failure, fromPrivatePlace, judgeIn, recordClosed } from '../conversation';

/** Every workspace of the device; `chats`, its chats folder. */
export type OutsideWorkspace = AccessWorkspace & { readonly id?: string; readonly chats?: string };

/** Why the file is left out, and whether what it holds is *Private*. */
export interface OutsideVerdict {
  readonly refusal: AttachmentRefusal | null;
  readonly private: boolean;
}

const refused = (refusal: AttachmentRefusal): OutsideVerdict => ({ refusal, private: false });

export async function judgeOutside(workspaces: readonly OutsideWorkspace[], file: string, mayReadPrivate: boolean): Promise<OutsideVerdict> {
  let names: readonly string[];
  try {
    names = [file, await placeOnDisk(file)];
    if (await isLinked(file)) {
      return refused('linked');
    }
  } catch (error) {
    return refused(failure(error));
  }
  const denied = names.map((name) => deniedPath(name)).find((hit) => hit !== null);
  if (denied !== undefined && denied !== null) {
    return refused(denied.reason);
  }
  if (workspacesUnread(workspaces)) {
    return refused('closed');
  }
  const verdicts = workspaces.flatMap((workspace) => names.flatMap((name) => inWorkspace(workspace, name, mayReadPrivate)));
  return verdicts.some((verdict) => verdict.closed) ? refused('closed') : { refusal: null, private: verdicts.some((verdict) => verdict.private) };
}

/** What one workspace's lists say of `name`, once per folder of it that holds the file; nothing when none does. */
function inWorkspace(workspace: OutsideWorkspace, name: string, mayReadPrivate: boolean): { readonly closed: boolean; readonly private: boolean }[] {
  // Judged alone, whichever workspace is open, and each folder under an id of its own: one may stand in no registry.
  const sources = workspace.sources.map((source, index) => ({ ...source, vaultId: String(index) }));
  const access = vaultAccessOf([{ ...workspace, active: true, sources }], mayReadPrivate);
  return sources.flatMap((source) =>
    placesIn(source, name).map((rel) => {
      const judge = judgeIn(source.vaultId, access, workspace.chats);
      return { closed: closedFor(judge, rel) || recordClosed(judge, rel, null), private: fromPrivatePlace(judge, rel, rel) };
    }),
  );
}

/** Where `name` lies in a folder: under it as written, where it really is, or where a marked folder of it leads. */
function placesIn(source: AccessWorkspace['sources'][number], name: string): string[] {
  const roots: readonly (readonly [string, string | undefined])[] = [['', source.path], ['', source.real], ...Object.entries(source.inner ?? {})];
  return roots.flatMap(([folder, root]) => {
    const rel = root === undefined || root === '' ? null : relativeInside(root, name);
    return rel === null ? [] : [[folder, rel].filter((part) => part !== '').join('/')];
  });
}

const gone = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');

/** `file` with every link followed; for one that is gone, its nearest folder that stands with the rest as named. */
async function placeOnDisk(file: string): Promise<string> {
  for (let at = path.resolve(file); ; at = path.dirname(at)) {
    try {
      return path.join(await fsp.realpath(at), path.relative(at, path.resolve(file)));
    } catch (error) {
      if (!gone(error)) {
        throw error;
      }
      if (path.dirname(at) === at) {
        return path.resolve(file);
      }
    }
  }
}

/** Whether a file on disk has a second name there; one that is gone has none. */
export async function isLinked(file: string): Promise<boolean> {
  try {
    return hasOtherNames(await fsp.stat(file));
  } catch (error) {
    if (gone(error)) {
      return false;
    }
    throw error;
  }
}
