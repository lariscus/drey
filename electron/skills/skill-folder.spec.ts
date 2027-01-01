import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { filesBeside } from './skill-folder';

it('takes the text files of the folder along, and no key, no link to another folder, no comments and nothing that is no text', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-skill-folder-'));
  const write = (file: string, text: string | Uint8Array): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  try {
    for (const file of ['SKILL.md', 'table.md', 'scripts/check.py', 'scripts/SKILL.md', '.env', 'id_rsa', 'node_modules/a/index.js', '.git/config', 'SKILL.md.review.yaml', '../outside/diary.md']) {
      write(`skill/${file}`, 'text');
    }
    write('skill/picture.bin', new Uint8Array([0xff, 0xfe, 0x00]));
    symlinkSync(path.join(root, 'outside'), path.join(root, 'skill/linked'), 'junction');
    expect((await filesBeside(path.join(root, 'skill'))).map(({ path: file }) => file)).toEqual(['scripts/SKILL.md', 'scripts/check.py', 'table.md']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
