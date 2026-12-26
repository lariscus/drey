/**
 * The package of a plugin as a folder of its own, apart from the plugin that runs: it is kept so that the owner can go
 * back to it (`electron/own-versions/`). It holds what the package brought and nothing the person or the plugin wrote.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { carryOver, filesOfPackage, writeFileList } from './plugin-data';
import { exchange, settleExchange, stagingFolder } from './plugin-exchange';

/** Copies the package of the plugin in `installed` into the empty folder `to`. */
export async function copyPackage(installed: string, to: string): Promise<void> {
  await copyFiles(installed, to, await filesOfPackage(installed));
}

/**
 * Puts a kept package in place of the installed plugin, with what the plugin and the person saved there. Only while the
 * plugin does not run. The exchange is the installer's (`plugin-exchange.ts`): cut off, the next start settles it, and
 * a second call then begins again.
 */
export async function installKept(userRoot: string, id: string, kept: string, log: (message: string) => void): Promise<void> {
  const target = path.join(userRoot, id);
  const staging = stagingFolder(userRoot, id);
  await settleExchange(userRoot, id, log);
  await fs.promises.rm(staging, { recursive: true, force: true });
  const files = await filesOfPackage(kept);
  await copyFiles(kept, staging, files, { list: false });
  if (fs.existsSync(target)) {
    await carryOver(target, staging, files);
  }
  await writeFileList(staging, files);
  await exchange(userRoot, id, (previous) => carryOver(previous, staging, files), log);
}

async function copyFiles(from: string, to: string, files: readonly string[], { list } = { list: true }): Promise<void> {
  await fs.promises.mkdir(to, { recursive: true });
  for (const name of files) {
    await fs.promises.mkdir(path.dirname(path.join(to, name)), { recursive: true });
    await fs.promises.copyFile(path.join(from, name), path.join(to, name));
  }
  if (list) {
    await writeFileList(to, files);
  }
}
