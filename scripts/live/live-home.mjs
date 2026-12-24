/**
 * req-1012: the live home on disk — a folder outside every checkout (default `<repo parent>/Drey-live`)
 * holding `live.json`, one self-contained build per commit under `builds/<sha>/`, the ready markers the builds write
 * (`ready/<sha>.json`), the logs of the apps it started, the snapshots taken before a trial, and the results of the
 * reopen after a reject (`reopen/<sha>.json`, written by the tickets plugin of the build he is back on).
 *
 * The snapshots copy files and never read them: the engine home and Drey's user data hold secrets.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { programInside } from './live-proc.mjs';
import { emptyLiveState, parseLiveState } from './live-state.mjs';

/** The default live home: `Drey-live` beside the main checkout of the repository. */
export function defaultLiveHome(mainCheckout) {
  return path.join(path.dirname(path.resolve(mainCheckout)), 'Drey-live');
}

/** The Drey Service home the builds share (`~/.drey-engine`, ADR-0092). */
export const engineHomeOf = (env = process.env) => path.join(env.USERPROFILE ?? env.HOME ?? os.homedir(), '.drey-engine');

/** Drey's user data when no build has reported its own yet. */
export const defaultUserData = (env = process.env) => path.join(env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'), 'drey');

/** The engine home's files a build may migrate: everything at its top but the lock, the logs and the launcher. */
/** How many snapshots are kept: the last two trials'. */
export const SNAPSHOTS_KEPT = 2;

const ENGINE_SKIP = new Set(['service.lock', 'service.log', 'service-start.log', 'start-service.vbs', 'service.starting']);

export class LiveHome {
  constructor(root) {
    this.root = path.resolve(root);
  }

  get stateFile() {
    return path.join(this.root, 'live.json');
  }

  slotDir(sha) {
    return path.join(this.root, 'builds', sha);
  }

  readyFile(sha) {
    return path.join(this.root, 'ready', `${sha}.json`);
  }

  reopenFile(sha) {
    return path.join(this.root, 'reopen', `${sha}.json`);
  }

  logFile(sha, at) {
    return path.join(this.root, 'logs', `${sha}-${at.replace(/[:.]/g, '-')}.log`);
  }

  snapshotDir(sha) {
    return path.join(this.root, 'snapshots', sha);
  }

  read() {
    return existsSync(this.stateFile) ? parseLiveState(readFileSync(this.stateFile, 'utf8')) : emptyLiveState();
  }

  /** Atomic: a reader (the app's status call) never sees half a file. */
  write(state) {
    mkdirSync(this.root, { recursive: true });
    const temp = `${this.stateFile}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(temp, this.stateFile);
  }

  slots() {
    const dir = path.join(this.root, 'builds');
    return existsSync(dir) ? readdirSync(dir).filter((name) => !name.startsWith('.') && existsSync(path.join(dir, name, 'slot.json'))) : [];
  }

  slotExists(sha) {
    return existsSync(path.join(this.slotDir(sha), 'slot.json'));
  }

  /** The slot's manifest: `{ sha, builtAt, serviceStamp, source }`; null when the slot is missing or broken. */
  manifest(sha) {
    try {
      return JSON.parse(readFileSync(path.join(this.slotDir(sha), 'slot.json'), 'utf8'));
    } catch {
      return null;
    }
  }

  /**
   * Removes a slot whole or not at all: it is renamed out of `builds/` first, which Windows refuses while a program
   * runs from it (its Electron, a launcher whose folder it is): then the slot stays as it was and this throws. Linux
   * would rename it under the program, so there the processes are asked first.
   */
  removeSlot(sha) {
    const user = programInside(this.slotDir(sha));
    if (user !== null) {
      throw new Error(`the build ${sha} is in use (pid ${user})`);
    }
    const doomed = path.join(this.root, 'builds', `.removing-${sha}-${process.pid}`);
    renameSync(this.slotDir(sha), doomed);
    rmSync(doomed, { recursive: true, force: true, maxRetries: 3 });
  }

  /** What an earlier removal could not finish (a file still open then); best effort. */
  clearLeftovers() {
    const dir = path.join(this.root, 'builds');
    for (const name of existsSync(dir) ? readdirSync(dir) : []) {
      if (name.startsWith('.removing-')) {
        try {
          rmSync(path.join(dir, name), { recursive: true, force: true });
        } catch {
          // still open: the next sweep tries again
        }
      }
    }
  }

  serviceReadyFile(sha) {
    return path.join(this.root, 'ready', `${sha}.service.json`);
  }

  shownFile(sha) {
    return path.join(this.root, 'ready', `${sha}.shown.json`);
  }

  clearReady(sha) {
    rmSync(this.readyFile(sha), { force: true });
    rmSync(this.serviceReadyFile(sha), { force: true });
    rmSync(this.shownFile(sha), { force: true });
  }

  /** The marker a build writes the moment its window shows (before its plugins are through); null before. */
  readShown(sha) {
    try {
      return JSON.parse(readFileSync(this.shownFile(sha), 'utf8'));
    } catch {
      return null;
    }
  }

  /** The marker the tickets plugin writes once this build adopted or started Drey Service; null before. */
  readServiceReady(sha) {
    try {
      return JSON.parse(readFileSync(this.serviceReadyFile(sha), 'utf8'));
    } catch {
      return null;
    }
  }

  /** The marker a build writes once its window shows and its plugins are loaded; null before. */
  readReady(sha) {
    try {
      return JSON.parse(readFileSync(this.readyFile(sha), 'utf8'));
    } catch {
      return null;
    }
  }

  /**
   * Copies the state files of the engine home and the user data's config files before a trial, as a passive copy:
   * nothing ever puts it back by itself (ADR-0140 §5). The two newest are kept, in `snapshots/<sha>/`.
   */
  snapshot(sha, { engineHome, userData }, at = new Date().toISOString()) {
    const into = this.snapshotDir(sha);
    rmSync(into, { recursive: true, force: true });
    mkdirSync(into, { recursive: true });
    const engine = copyTop(engineHome, path.join(into, 'engine'), (name) => !ENGINE_SKIP.has(name));
    copyTree(path.join(engineHome, 'fleet', 'chains'), path.join(into, 'engine', 'fleet', 'chains'));
    copyTop(path.join(engineHome, 'fleet'), path.join(into, 'engine', 'fleet'), (name) => name === 'chain-vault.json');
    const user = copyTop(userData, path.join(into, 'userdata'), (name) => name.endsWith('.json'));
    writeFileSync(path.join(into, 'snapshot.json'), `${JSON.stringify({ sha, at, engineHome, userData, engine, user }, null, 2)}\n`);
    this.pruneSnapshots(SNAPSHOTS_KEPT);
    return { engine, user };
  }

  /** The snapshots on disk, newest first: `{ sha, at }`. */
  snapshots() {
    const dir = path.join(this.root, 'snapshots');
    const found = [];
    for (const name of existsSync(dir) ? readdirSync(dir) : []) {
      try {
        const meta = JSON.parse(readFileSync(path.join(dir, name, 'snapshot.json'), 'utf8'));
        found.push({ sha: name, at: typeof meta.at === 'string' ? meta.at : '' });
      } catch {
        found.push({ sha: name, at: '' });
      }
    }
    return found.sort((a, b) => b.at.localeCompare(a.at));
  }

  pruneSnapshots(keep) {
    for (const old of this.snapshots().slice(keep)) {
      rmSync(this.snapshotDir(old.sha), { recursive: true, force: true });
    }
  }

  snapshotExists(sha) {
    return existsSync(path.join(this.snapshotDir(sha), 'snapshot.json'));
  }
}

/** Copies the files directly in `from` that `keep` accepts; the count. */
function copyTop(from, to, keep) {
  if (!existsSync(from)) {
    return 0;
  }
  let count = 0;
  for (const name of readdirSync(from)) {
    const file = path.join(from, name);
    if (keep(name) && statSync(file).isFile()) {
      mkdirSync(to, { recursive: true });
      copyFileSync(file, path.join(to, name));
      count += 1;
    }
  }
  return count;
}

function copyTree(from, to) {
  if (!existsSync(from)) {
    return;
  }
  for (const name of readdirSync(from)) {
    const file = path.join(from, name);
    if (statSync(file).isDirectory()) {
      copyTree(file, path.join(to, name));
    } else {
      mkdirSync(to, { recursive: true });
      copyFileSync(file, path.join(to, name));
    }
  }
}
