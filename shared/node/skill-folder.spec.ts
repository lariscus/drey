import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { filesBeside } from './skill-folder';

it('takes the text files of the folder along, and no key, no link to another folder and no comments; a file that is no text, too large, a hard link or named with hidden signs is named with the reason', async () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'drey-skill-folder-'));
  const write = (file: string, text: string | Uint8Array): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  try {
    for (const file of ['SKILL.md', 'table.md', 'scripts/check.py', 'scripts/SKILL.md', '.env', 'id_rsa', 'node_modules/a/index.js', '.git/config', 'SKILL.md.review.yaml', '../outside/diary.md']) {
      write(`skill/${file}`, 'text');
    }
    write('skill/rules\u200b/a.md', 'x');
    write('skill/picture.bin', new Uint8Array([0xff, 0xfe, 0x00]));
    symlinkSync(path.join(root, 'outside'), path.join(root, 'skill/linked'), 'junction');
    write('skill/scripts/old.txt', new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c]));
    write('skill/data.csv', 'x'.repeat(1024 * 1024 + 1));
    write('skill/logo.png', 'x');
    linkSync(path.join(root, 'outside/diary.md'), path.join(root, 'skill/diary.md'));
    const { files, left } = await filesBeside(path.join(root, 'skill'));
    expect(files.map(({ path: file }) => file)).toEqual(['scripts/SKILL.md', 'scripts/check.py', 'table.md']);
    expect(left).toEqual([{ path: 'data.csv', why: 'large' }, { path: 'diary.md', why: 'linked' }, { path: 'logo.png', why: 'binary' }, { path: 'picture.bin', why: 'binary' }, { path: 'rules\u200b', why: 'hidden-signs' }, { path: 'scripts/old.txt', why: 'binary' }]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
