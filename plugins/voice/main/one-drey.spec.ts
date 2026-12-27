import { expect, it } from 'vitest';
import { OneDrey } from './one-drey';

/** Only Windows has the claim: only there Drey installs a voice. */
const REFUSED = process.platform === 'win32' ? 'busy' : 'done';
const done = (): Promise<'done'> => Promise.resolve('done');

it('lets one Drey at the folder, which may do several things at once, and the other one after it', async () => {
  const folder = `C:/voice-${process.pid}-${Date.now()}`;
  const [mine, others, elsewhere] = [new OneDrey(folder), new OneDrey(folder.toUpperCase()), new OneDrey(`${folder}-other`)];
  let end!: () => void;
  const long = mine.during(() => new Promise<void>((resolve) => (end = resolve)));
  await expect.poll(() => end).toBeDefined();
  expect([await others.during(done), await mine.during(done), await others.during(done), await elsewhere.during(done)]).toEqual([REFUSED, 'done', REFUSED, 'done']);
  end();
  await long;
  expect(await others.during(done)).toBe('done');
  expect(await mine.during(done)).toBe('done');
});

it('is free again after a failure', async () => {
  const folder = `C:/voice-failed-${process.pid}-${Date.now()}`;
  await expect(new OneDrey(folder).during(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
  expect(await new OneDrey(folder).during(done)).toBe('done');
});
