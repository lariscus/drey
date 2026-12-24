import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasOtherNames, isLinkedFileRefusal, LINKED_FILE_REASON, LinkedFileRefusal } from './linked-file';
import { ReadGate } from './read-gate';
import { readSingleLinkHead, readSingleLinkText } from './single-link-read';

/** D-337: a real hard link on the temp folder's volume (no privilege needed, `fs.linkSync`). */
describe('a hard link to a secret (D-337)', () => {
  let dir: string;
  let secret: string;
  let linked: string;
  let plain: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-hardlink-'));
    secret = path.join(dir, '.env');
    linked = path.join(dir, 'notes.txt');
    plain = path.join(dir, 'plain.md');
    fs.writeFileSync(secret, 'TOKEN=hunter2\n');
    fs.linkSync(secret, linked);
    fs.writeFileSync(plain, '# a note\n');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('passes the deny list by its ordinary name: the list judges names, and the link has the secret inside', () => {
    expect(ReadGate.BUILT_IN.runRefusal('.env')).not.toBeNull();
    expect(ReadGate.BUILT_IN.runRefusal('notes.txt')).toBeNull();
    expect(fs.readFileSync(linked, 'utf8')).toBe('TOKEN=hunter2\n');
    expect(fs.statSync(linked).nlink).toBe(2);
  });

  it('is refused by every single-link read, with the reason and not the other name', async () => {
    for (const read of [() => readSingleLinkText(linked), () => readSingleLinkHead(linked, 64)]) {
      const error = await read().then(() => null, (failure: unknown) => failure);
      expect(isLinkedFileRefusal(error)).toBe(true);
      expect((error as Error).message).toBe(LINKED_FILE_REASON);
      expect((error as Error).message).not.toContain('.env');
    }
  });

  it('refuses the secret under its own name too: both names are the same file, with two names', async () => {
    await expect(readSingleLinkText(secret)).rejects.toBeInstanceOf(LinkedFileRefusal);
  });

  it('reads a file with one name, its text and its time through one handle', async () => {
    const read = await readSingleLinkText(plain);
    expect(read.text).toBe('# a note\n');
    expect(read.mtimeMs).toBe(fs.statSync(plain).mtimeMs);
    expect(new TextDecoder().decode(await readSingleLinkHead(plain, 3))).toBe('# a');
  });

  it('reads the remaining name again once the other is gone', async () => {
    fs.rmSync(secret);
    expect((await readSingleLinkText(linked)).text).toBe('TOKEN=hunter2\n');
  });

  it('counts only regular files: a folder has several names by nature (`.` and its entries)', () => {
    expect(hasOtherNames(fs.statSync(dir))).toBe(false);
    expect(hasOtherNames({ isFile: () => true, nlink: 2n })).toBe(true);
    expect(hasOtherNames({ isFile: () => true, nlink: 1 })).toBe(false);
  });

  it('knows the refusal by its name, as a copy of the module in another bundle builds it', () => {
    const foreign = Object.assign(new Error(LINKED_FILE_REASON), { name: 'LinkedFileRefusal' });
    expect(isLinkedFileRefusal(foreign)).toBe(true);
    expect(isLinkedFileRefusal(new Error(LINKED_FILE_REASON))).toBe(false);
    expect(isLinkedFileRefusal('LinkedFileRefusal')).toBe(false);
  });
});
