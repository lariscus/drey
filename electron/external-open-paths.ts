import * as fs from 'node:fs';
import * as path from 'node:path';
import { isExternalOpenPath } from '../shared/external-open';
import { stepsBelow } from './read-only-folders';

/** ADR-0054: which launch arguments are files to open, and which registered vault holds a path. */

/**
 * The Markdown / text files an OS launch asks Drey to open: every argv entry
 * that is not a switch, has a registered extension and is an existing file,
 * made absolute against `cwd`, de-duplicated, in order.
 *
 * `argv` is the raw `process.argv` of the launch (also what `second-instance`
 * delivers). Packaged, entry 0 is the exe; in dev (`electron .`) entry 1 is
 * the app path as well. Chromium / Playwright switches start with `-` and are
 * skipped; anything else has to survive the extension and stat checks, so a
 * stray switch *value* can never open anything.
 */
export function extractOpenPaths(
  argv: readonly string[],
  options: { isPackaged: boolean; cwd: string },
): string[] {
  const found: string[] = [];
  for (const arg of argv.slice(options.isPackaged ? 1 : 2)) {
    if (arg.startsWith('-') || !isExternalOpenPath(arg)) {
      continue;
    }
    const absolute = path.resolve(options.cwd, arg);
    try {
      if (!fs.statSync(absolute).isFile()) {
        continue;
      }
    } catch {
      continue;
    }
    if (!found.includes(absolute)) {
      found.push(absolute);
    }
  }
  return found;
}

/** The registry facts the gate needs -- `VaultManager.listVaults()` satisfies it. */
export interface VaultRoot {
  readonly id: string;
  readonly path: string;
  /** Shown in a refusal ("<name> is read only."). */
  readonly name?: string;
  /** `reference` = a folder the workspace marks Read only (req-703). */
  readonly kind?: string;
}

/** Resolves symlinks / 8.3 names when the path exists, else just normalises. */
export function canonical(p: string): string {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
}

/** `target` below `root`, null for `root` itself and what lies outside. */
function relativeInside(root: string, target: string): string | null {
  const relative = path.relative(root, target);
  if (relative === '') {
    return null;
  }
  if (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
    return relative;
  }
  const steps = stepsBelow(root, target) ?? 0;
  return steps === 0 ? null : target.split(path.sep).slice(-steps).join(path.sep);
}

/**
 * The registered vault `absolutePath` sits in (the deepest one when vaults
 * nest) and its vault-relative forward-slash path, or `null` when it sits in
 * none. `path.relative` compares case-insensitively on win32, which is what
 * the containment test needs; the relative remainder keeps the file's real
 * casing. Elsewhere a folder reached by another spelling, on a disk that
 * ignores case, is found by what it is (`stepsBelow`).
 */
export function locateInVaults(
  vaults: readonly VaultRoot[],
  absolutePath: string,
): { vaultId: string; path: string } | null {
  const target = canonical(absolutePath);
  let best: { vaultId: string; rootLength: number; path: string } | null = null;
  for (const vault of vaults) {
    const root = canonical(vault.path);
    const relative = relativeInside(root, target);
    if (relative === null) {
      continue;
    }
    if (best === null || root.length > best.rootLength) {
      best = { vaultId: vault.id, rootLength: root.length, path: relative.split(path.sep).join('/') };
    }
  }
  return best === null ? null : { vaultId: best.vaultId, path: best.path };
}
