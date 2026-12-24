import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeptSlip } from './kept-slip';

let dir: string;

beforeEach(() => {
  dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-slip-')), 'quick-capture');
});
afterEach(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }));

describe('KeptSlip', () => {
  it('has the newest text and the clipping after a restart, and nothing once they were given up', async () => {
    const slip = new KeptSlip(dir);
    slip.setText('a');
    slip.setText('a thought');
    slip.setClipping(Buffer.from('picture'));
    await slip.idle();

    const next = new KeptSlip(dir);
    expect(next.text).toBe('a thought');
    expect(next.clipping?.toString()).toBe('picture');

    next.clear();
    await next.idle();
    expect(new KeptSlip(dir)).toMatchObject({ text: '', clipping: null });
  });

  it('writes what still waits at the end of the process', () => {
    const slip = new KeptSlip(dir);
    slip.setText('typed just now');
    slip.finishWrites();
    expect(new KeptSlip(dir).text).toBe('typed just now');
  });
});
