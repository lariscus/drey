/**
 * Start with Windows follows the current build. The `Run` value names the engine home's `start-service.vbs`, a
 * stable path; the launcher inside it names the build Drey Service was started from when it registered (its
 * Electron and its `service-main.js`, `packages/drey-service/src/launch.ts`). A build of the live home
 * lies in its own slot (`builds/<sha>/`), so after a switch the launcher still started the build switched away from —
 * on an app-only switch the service keeps running from the old slot and never writes it again.
 *
 * So every switch that settles on a build points the launcher at that build's slot: the slot folder in its paths is
 * replaced, nothing else (every slot has the same layout), in the encoding it was written in (UTF-16LE with a BOM, which
 * wscript reads whatever the profile path holds). No launcher (start with Windows is off), or one that names no slot of
 * this live home (a checkout's service registered it), is left alone. The registry is never touched, and nothing here
 * ever throws: a switch must still start the current build (ADR-0140 §3).
 */
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const AUTOSTART_LAUNCHER = 'start-service.vbs';

const BOM_UTF16LE = Buffer.from([0xff, 0xfe]);
const RENAME_RETRIES = 5;
const RENAME_WAIT_MS = 100;

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const slotPathOf = (buildsDir) => {
  const prefix = path.resolve(buildsDir) + path.sep;
  return { prefix, pattern: new RegExp(`${escapeRegExp(prefix)}([^\\\\/"]+)(?=[\\\\/])`, 'gi') };
};

/** `text` with every slot folder of `buildsDir` replaced by `sha`'s; the same text when it names none. */
export function launcherFor(text, buildsDir, sha) {
  const { prefix, pattern } = slotPathOf(buildsDir);
  return text.replace(pattern, () => `${prefix}${sha}`);
}

/** The slot of `buildsDir` the launcher text names; null when it names none. */
export function slotNamedIn(text, buildsDir) {
  const { pattern } = slotPathOf(buildsDir);
  return pattern.exec(text)?.[1] ?? null;
}

/** A launcher's text and how to write it back the same way. */
export function decodeLauncher(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: bytes.subarray(2).toString('utf16le'), encode: (text) => Buffer.concat([BOM_UTF16LE, Buffer.from(text, 'utf16le')]) };
  }
  return { text: bytes.toString('utf8'), encode: (text) => Buffer.from(text, 'utf8') };
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A rename retried while Windows holds the target for a moment (a scanner, an indexer). */
export function renameRetried(from, to, rename = renameSync) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      if (attempt >= RENAME_RETRIES || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
        throw error;
      }
      pause(RENAME_WAIT_MS * attempt);
    }
  }
}

/** The slot the engine home's launcher starts; null without a launcher or when it names no slot of this home. */
export function launcherSlot({ home, engineHome }) {
  try {
    const file = path.join(engineHome, AUTOSTART_LAUNCHER);
    return existsSync(file) ? slotNamedIn(decodeLauncher(readFileSync(file)).text, path.join(home.root, 'builds')) : null;
  } catch {
    return null;
  }
}

/**
 * Points the engine home's launcher at the slot of `sha` (`home` a `LiveHome`); whether it was changed. Written
 * through a temp file and a rename, so a log-in reads the old launcher or the new one, never half of one. Never throws.
 */
export function pointAutostart({ home, engineHome, sha, log = () => undefined, rename = renameSync }) {
  const file = path.join(engineHome, AUTOSTART_LAUNCHER);
  const temp = `${file}.${process.pid}.tmp`;
  try {
    if (sha === null || !existsSync(file)) {
      return false;
    }
    const buildsDir = path.join(home.root, 'builds');
    const { text, encode } = decodeLauncher(readFileSync(file));
    if (slotNamedIn(text, buildsDir) === null) {
      log('start with Windows names no build of this live home: left as it is');
      return false;
    }
    const after = launcherFor(text, buildsDir, sha);
    if (after === text) {
      return false;
    }
    writeFileSync(temp, encode(after));
    renameRetried(temp, file, rename);
    log(`start with Windows now starts ${sha}`);
    return true;
  } catch (error) {
    try {
      rmSync(temp, { force: true });
    } catch {
      // the temp file is a leftover at worst
    }
    log(`start with Windows still names the old build: ${error.message}`);
    return false;
  }
}
