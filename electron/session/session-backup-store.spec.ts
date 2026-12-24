import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => env.userData } }));

import { SessionBackupStore } from './session-backup-store';

const ID = '11111111-1111-4111-8111-111111111111';

describe('SessionBackupStore', () => {
  let store: SessionBackupStore;
  const dir = (): string => path.join(env.userData, 'session-backups');

  beforeEach(() => {
    env.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-backups-'));
    store = new SessionBackupStore();
  });

  afterEach(() => fs.rmSync(env.userData, { recursive: true, force: true }));

  it('keeps the text with the state of the file it was typed over, and when it was written', async () => {
    const meta = { base: { modifiedMs: 7, content: 'saved' }, external: 'E:/out/a.md' };
    await store.write(ID, 'typed', meta);
    const read = await new SessionBackupStore().read(ID);
    expect(read).toEqual({ content: 'typed', savedMs: fs.statSync(path.join(dir(), `${ID}.txt`)).mtimeMs, ...meta });
    // The text itself stays a plain file.
    expect(fs.readFileSync(path.join(dir(), `${ID}.txt`), 'utf8')).toBe('typed');
  });

  it('gives the text of an older Drey back without a state, also when the state beside it is damaged', async () => {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(path.join(dir(), `${ID}.txt`), 'old copy');
    expect(await store.read(ID)).toEqual({ content: 'old copy', savedMs: expect.any(Number) });
    fs.writeFileSync(path.join(dir(), `${ID}.base.json`), '{"base":{"modi');
    expect(await store.read(ID)).toEqual({ content: 'old copy', savedMs: expect.any(Number) });
  });

  it('the last write asked for is the one that stays, and a deletion takes both files', async () => {
    const texts = Array.from({ length: 20 }, (_, n) => `text ${n}`);
    await Promise.all(texts.map((text) => store.write(ID, text, { base: { modifiedMs: 1, content: 'b' } })));
    expect((await store.read(ID))?.content).toBe('text 19');
    const last = store.write(ID, 'late');
    await store.delete([ID]);
    await last;
    expect(fs.readdirSync(dir())).toEqual([]);
    // The same id again starts over with its state.
    await store.write(ID, 'again', { base: { modifiedMs: 1, content: 'b' } });
    expect((await store.read(ID))?.base).toEqual({ modifiedMs: 1, content: 'b' });
  });

  it('finishes at once what still waits, the newest text of each copy, and brings no removed one back', async () => {
    const OTHER = '22222222-2222-4222-8222-222222222222';
    const writes = [store.write(ID, 'first'), store.write(ID, 'newest', { external: 'E:/out/a.md' }), store.write(OTHER, 'gone')];
    const removal = store.delete([OTHER]);
    store.finishWrites(); // nothing asynchronous has run yet
    expect(fs.readFileSync(path.join(dir(), `${ID}.txt`), 'utf8')).toBe('newest');
    expect(JSON.parse(fs.readFileSync(path.join(dir(), `${ID}.base.json`), 'utf8'))).toEqual({ external: 'E:/out/a.md' });
    expect(fs.existsSync(path.join(dir(), `${OTHER}.txt`))).toBe(false);
    await Promise.all([...writes, removal]);
    fs.rmSync(dir(), { recursive: true });
    store.finishWrites(); // what is written waits no more
    expect(fs.existsSync(dir())).toBe(false);
  });

  it('refuses an id that is no id', async () => {
    await store.write('../evil', 'x');
    expect(await store.read('../evil')).toBeNull();
    expect(fs.existsSync(dir())).toBe(false);
  });
});
