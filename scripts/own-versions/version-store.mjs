/**
 * Where a made version goes (ADR-0165): its files into the folder of versions, its receipt into the home of Drey Service.
 * The receipt is written last and once, so a version without one was not finished and is not offered.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import os from 'node:os';
import path from 'node:path';
import { nameOfVersion, parseReceipt, RECEIPT_FORMAT, RECEIPTS_FOLDER, VERSIONS_FOLDER } from '../../shared/own-versions/receipt.ts';

export const defaultHome = () => path.join(os.homedir(), '.drey-engine');

export async function sha256Of(file) {
  const hash = createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

const lives = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

export class VersionStore {
  constructor({ folder, home = defaultHome() }) {
    this.folder = folder;
    this.own = path.join(home, VERSIONS_FOLDER);
    this.receiptsFolder = path.join(this.own, RECEIPTS_FOLDER);
  }

  /** Every receipt there is; one that cannot be read stops the command, because the counter comes from them. */
  receipts() {
    if (!existsSync(this.receiptsFolder)) return [];
    return readdirSync(this.receiptsFolder)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        const receipt = parseReceipt(JSON.parse(readFileSync(path.join(this.receiptsFolder, name), 'utf8')));
        if (receipt === null) throw new Error(`${path.join(this.receiptsFolder, name)} is no receipt this command knows`);
        return receipt;
      });
  }

  /** Runs `make` while no other version is made: two would take the same number. */
  async alone(make) {
    mkdirSync(this.own, { recursive: true });
    const lock = path.join(this.own, 'making.lock');
    const other = existsSync(lock) ? Number(readFileSync(lock, 'utf8')) : 0;
    if (other > 0 && lives(other)) throw new Error(`another version is being made (process ${other})`);
    if (other > 0 || existsSync(lock)) rmSync(lock);
    writeFileSync(lock, String(process.pid), { flag: 'wx' });
    try {
      return await make();
    } finally {
      rmSync(lock, { force: true });
    }
  }

  /** Copies a built file into the folder of versions and answers what the receipt says of it. */
  async takeIn(from, file = path.basename(from)) {
    mkdirSync(this.folder, { recursive: true });
    const target = path.join(this.folder, file);
    copyFileSync(from, `${target}.new`);
    const taken = { file, size: statSync(from).size, sha256: await sha256Of(from) };
    if ((await sha256Of(`${target}.new`)) !== taken.sha256) throw new Error(`${file} was not copied whole`);
    renameSync(`${target}.new`, target);
    return taken;
  }

  /** A part somebody else made: its JSON, with the file beside it. */
  async takePart(partFile) {
    const part = JSON.parse(readFileSync(partFile, 'utf8'));
    const taken = await this.takeIn(path.join(path.dirname(partFile), path.basename(part.file)));
    if (taken.sha256 !== part.sha256 || taken.size !== part.size) throw new Error(`${part.file} is not the file ${partFile} describes`);
    return part;
  }

  /** Writes the receipt, once and never again. What the command of a part has checked (`checks` in its JSON) goes along with the rest. */
  writeReceipt({ title, ticket, parts: made, checks: own, madeAt = new Date() }) {
    const parts = made.map(({ checks: _, ...part }) => part);
    const checks = [...own, ...made.flatMap((part) => part.checks ?? [])];
    const receipt = parseReceipt({ format: RECEIPT_FORMAT, name: nameOfVersion(parts[0]), madeAt: madeAt.toISOString(), title, ticket, parts, checks });
    if (receipt === null) throw new Error('what was made does not fit the format of a receipt');
    mkdirSync(this.receiptsFolder, { recursive: true });
    const target = path.join(this.receiptsFolder, `${receipt.name}.json`);
    if (existsSync(target)) throw new Error(`${target} is there already`);
    writeFileSync(`${target}.new`, `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'w', flush: true });
    renameSync(`${target}.new`, target);
    return target;
  }
}
