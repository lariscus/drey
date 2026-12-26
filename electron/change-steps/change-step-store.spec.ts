import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atomicWriteFile } from '../safe-file';
import { ChangeStepStore, KEEP_MS } from './change-step-store';

const at = (note: string, vaultId = 'v') => ({ vaultId, path: note });
const write = (before: string, after: string, extra: Partial<{ request: string; at: number }> = {}) => ({ request: 'r', origin: 'assistant', at: 1000, before, after, ...extra });

let root = '';
let clock = 1000;
const store = (): ChangeStepStore => new ChangeStepStore({ root, replace: atomicWriteFile, now: () => clock });

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'drey-step-store-'));
  clock = 1000;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('ChangeStepStore', () => {
  it('has the steps after a restart, per note and per vault', async () => {
    await store().record(at('a.md'), write('a\n', 'A\n'));
    expect(await store().list(at('a.md'))).toMatchObject([{ before: 'a\n', after: 'A\n' }]);
    expect(await store().list(at('b.md'))).toEqual([]);
    expect(await store().list(at('a.md', 'w'))).toEqual([]);
  });

  it('loses no write of several at once', async () => {
    const one = store();
    await Promise.all(Array.from({ length: 8 }, (_, i) => one.record(at('a.md'), write(`${i}\n`, `${i + 1}\n`, { request: `r${i}` }))));
    expect(await one.list(at('a.md'))).toHaveLength(8);
  });

  it('puts the step back as it was when a write did not happen', async () => {
    const one = store();
    await one.record(at('a.md'), write('a\n', 'b\n'));
    const second = await one.record(at('a.md'), write('b\n', 'c\n'));
    await second.drop();
    expect(await one.list(at('a.md'))).toMatchObject([{ before: 'a\n', after: 'b\n' }]);
  });

  it('follows a renamed folder, also to another case, and goes with a deleted one', async () => {
    const one = store();
    await one.record(at('Trips/a.md'), write('a\n', 'A\n'));
    await one.record(at('Tripsy.md'), write('t\n', 'T\n'));
    await one.rename(at('Trips'), at('trips'));
    expect(await one.list(at('trips/a.md'))).toHaveLength(1);
    await one.rename(at('trips'), at('old/trips'));
    expect(await one.list(at('old/trips/a.md'))).toHaveLength(1);
    expect(await one.list(at('trips/a.md'))).toEqual([]);
    await one.forget(at('old'));
    expect(await one.list(at('old/trips/a.md'))).toEqual([]);
    expect(await one.list(at('Tripsy.md'))).toHaveLength(1);
  });

  it('reads a damaged file as no steps and can keep new ones', async () => {
    const one = store();
    await one.record(at('a.md'), write('a\n', 'A\n'));
    const [name] = readdirSync(path.join(root, 'v'));
    writeFileSync(path.join(root, 'v', name!), '{"path":"a.md","steps":[{"id":1}');
    expect(await one.list(at('a.md'))).toEqual([]);
    await one.record(at('a.md'), write('A\n', 'B\n'));
    expect(await one.list(at('a.md'))).toHaveLength(1);
  });

  it('drops only what nobody looked at for a month', async () => {
    const one = store();
    await one.record(at('a.md'), write('a\n', 'A\n'));
    await one.record(at('b.md'), write('b\n', 'B\n', { at: 5000 }));
    clock = 1001 + KEEP_MS;
    await one.sweep();
    expect(await one.list(at('a.md'))).toEqual([]);
    expect(await one.list(at('b.md'))).toHaveLength(1);
  });

  it('answers and keeps nothing older than a month, also while the app goes on running', async () => {
    const one = store();
    await one.record(at('a.md'), write('a\n', 'A\n'));
    clock = 1001 + KEEP_MS;
    expect(await one.list(at('a.md'))).toEqual([]);
    expect(readdirSync(path.join(root, 'v'))).toEqual([]);
  });

  it('finds a step by its id, wherever its note is by now', async () => {
    const one = store();
    const { stepId } = await one.record(at('Trips/a.md'), write('a\n', 'A\n'));
    await one.rename(at('Trips'), at('old', 'w'));
    expect(await one.find(stepId)).toEqual(at('old/a.md', 'w'));
    expect(await one.find('none')).toBeNull();
  });

  it('leaves nothing of an earlier note where another one moves to', async () => {
    const one = store();
    await one.record(at('b.md'), write('b\n', 'B\n'));
    await one.rename(at('a.md'), at('b.md'));
    expect(await one.list(at('b.md'))).toEqual([]);
  });
});
