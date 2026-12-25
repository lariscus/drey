import { fakeMainContext } from '@drey/kernel/testing';
import { expect, it } from 'vitest';
import plugin from './index';

it('lists the web links of a note of the vault for the window', async () => {
  const note = '# Sources\n\nRead https://example.org/a, then https://example.org/a again.';
  const host = fakeMainContext({ vault: { read: (path) => Promise.resolve(path === 'a.md' ? note : '') } });
  await plugin.activate(host.ctx);
  expect(await host.invoke('linksInFile', 'a.md')).toEqual([{ url: 'https://example.org/a', under: 'Sources' }]);
});
