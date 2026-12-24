import { fakeMainContext } from '@drey/kernel/testing';
import { expect, it } from 'vitest';
import plugin from './index';

it('counts a note of the vault for the window', async () => {
  const host = fakeMainContext({ vault: { read: (path) => Promise.resolve(path === 'a.md' ? '# One\n\ntwo three' : '') } });
  await plugin.activate(host.ctx);
  expect(await host.invoke('countFile', 'a.md')).toEqual({ words: 3, headings: 1 });
});
