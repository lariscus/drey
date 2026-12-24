import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PatternRunner } from './pattern-runner';
import type { PatternCall } from './pattern-worker-protocol';

/** A thread like the real one: it runs the pattern on the text of a `replace`, and says of a `page` which notes came along. */
const THREAD = `
const { parentPort } = require('node:worker_threads');
parentPort.on('message', (call) => {
  const result = call.op === 'replace' ? new RegExp(call.query.text).test(call.text) : call.files.map((file) => file.records?.length ?? 'known');
  parentPort.postMessage({ ok: true, result });
});`;

const tries = (text: string, note: string): PatternCall => ({ op: 'replace', query: { tags: [], text, match: { regex: true } }, path: 'a.md', text: note, replacement: '' });
const HANGS = tries('(a+)+$', `${'a'.repeat(40)}!`);

describe('a pattern that does not come back', () => {
  let folder: string;
  let runner: PatternRunner;

  const start = (call: number, replaced: number): PatternRunner => {
    fs.writeFileSync(path.join(folder, 'thread.cjs'), THREAD);
    return (runner = new PatternRunner(path.join(folder, 'thread.cjs'), () => 'too slow', { call, replaced, idle: 60_000 }));
  };

  beforeEach(() => (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pattern-'))));
  afterEach(() => {
    runner.dispose();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it('is stopped after its time, and the next one runs', async () => {
    const patterns = start(2000, 50);
    await expect(patterns.run(HANGS)).rejects.toThrow('too slow');
    expect(await patterns.run(tries('b+', 'abc'))).toBe(true);
  });

  it('gives way to a newer search in its lane at once', async () => {
    const patterns = start(60_000, 50);
    const old = patterns.run(HANGS, 'list').catch((error: Error) => error.message);
    expect(await patterns.run(tries('b+', 'abc'), 'list')).toBe(true);
    expect(await old).toContain('newer search');
  });

  it('gets the sections of a note once, and all of them again on a new thread', async () => {
    const patterns = start(2000, 50);
    const files = [{ vaultId: 'v', path: 'a.md', records: [{ path: 'a.md', heading: 'H', line: 1, tags: [], text: 'x' }] }];
    const page = (): Promise<unknown> => patterns.run({ op: 'page', query: { tags: [], text: 'x' }, files: patterns.files(files), bounds: { offset: 0, limit: 1, withText: false } });
    expect(await page()).toEqual([1]);
    expect(await page()).toEqual(['known']);
    await expect(patterns.run(HANGS)).rejects.toThrow('too slow');
    expect(await page()).toEqual([1]);
  });
});
