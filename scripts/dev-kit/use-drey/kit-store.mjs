/** The kits this machine has: `~/.drey-kits/<version>-<hash>/`, outside every repository and shared by all of them. */
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openKit, writeFiles } from './kit.mjs';

/** `DREY_KITS_DIR` puts them elsewhere. */
export const kitsFolder = (env = process.env) => env['DREY_KITS_DIR'] || path.join(os.homedir(), '.drey-kits');

export function folderOf(pin, kits = kitsFolder()) {
  const [version, hash] = pin.split('+sha256.');
  return path.join(kits, `${version}-${hash.slice(0, 16)}`);
}

/** Puts an opened kit there, whole or not at all, and returns its folder. */
export function storeKit(kit, kits = kitsFolder()) {
  const folder = folderOf(kit.pin, kits);
  if (existsSync(folder) && isWhole(folder, kit.pin)) return folder;
  mkdirSync(kits, { recursive: true });
  const partial = mkdtempSync(path.join(kits, '.partial-'));
  try {
    writeFiles(kit.files, partial);
    rmSync(folder, { recursive: true, force: true });
    renameSync(partial, folder);
  } finally {
    rmSync(partial, { recursive: true, force: true });
  }
  return folder;
}

function isWhole(folder, pin) {
  try {
    return openKit(folder).pin === pin;
  } catch {
    return false;
  }
}
