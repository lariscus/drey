import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rangeOf, servePart } from './asset-range';

describe('rangeOf', () => {
  it.each([
    ['bytes=0-', { start: 0, end: 99 }],
    ['bytes=10-19', { start: 10, end: 19 }],
    ['bytes=90-500', { start: 90, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    ['bytes=100-', 'outside'],
    ['bytes=-0', 'outside'],
    ['bytes=20-10', 'none'],
    ['bytes=0-1,5-6', 'none'],
    ['bytes=-', 'none'],
    ['items=0-1', 'none'],
    [null, 'none'],
  ])('reads %s of 100 bytes', (header, expected) => {
    expect(rangeOf(header, 100)).toEqual(expected);
  });
});

describe('servePart', () => {
  let dir = '';
  let file = '';
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-range-'));
    file = path.join(dir, 'clip.MOV');
    fs.writeFileSync(file, '0123456789');
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ask = (range?: string, target = file): Promise<Response | null> => servePart(new Request('http://x/', range === undefined ? {} : { headers: { range } }), target, 'app://app');

  it('answers with exactly the bytes asked for, and says which', async () => {
    const answer = await ask('bytes=2-4');
    expect(await answer?.text()).toBe('234');
    expect(answer?.status).toBe(206);
    expect(Object.fromEntries(answer!.headers)).toMatchObject({ 'content-range': 'bytes 2-4/10', 'content-length': '3', 'content-type': 'video/mp4', 'access-control-allow-origin': 'app://app' });
  });

  it('refuses a range behind the end, leaves a request without one alone, and knows a missing file', async () => {
    expect((await ask('bytes=10-'))?.status).toBe(416);
    expect(await ask()).toBeNull();
    expect((await ask('bytes=0-', path.join(dir, 'gone.mp4')))?.status).toBe(404);
  });
});
