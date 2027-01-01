import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

/** Where the running terminal host is, and the key it opens to. */
export interface HostRecord {
  readonly pid: number;
  /** The name of its pipe on Windows, else the path of its socket. */
  readonly address: string;
  readonly key: string;
  /** The files it runs from: no update may take them away before it ends. */
  readonly files: readonly string[];
}

const FILE = 'host.json';

/** The folder of the terminal's part below the service's home. */
export const partFolderIn = (serviceHome: string): string => path.join(serviceHome, 'parts', 'terminal');

/** Null without one, or for one that cannot be read: then there is no host anybody could reach. */
export async function readHostRecord(folder: string): Promise<HostRecord | null> {
  try {
    const record = JSON.parse(await fsp.readFile(path.join(folder, FILE), 'utf8')) as Partial<HostRecord>;
    const usable = Number.isInteger(record.pid) && typeof record.address === 'string' && typeof record.key === 'string' && Array.isArray(record.files);
    return usable ? (record as HostRecord) : null;
  } catch {
    return null;
  }
}

/** For the eyes of this user only: the key is in it. */
export async function writeHostRecord(folder: string, record: HostRecord): Promise<void> {
  await fsp.writeFile(path.join(folder, FILE), JSON.stringify(record), { mode: 0o600 });
}

export async function removeHostRecord(folder: string): Promise<void> {
  await fsp.rm(path.join(folder, FILE), { force: true });
}
