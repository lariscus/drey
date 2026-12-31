import * as fs from 'node:fs';
import * as path from 'node:path';
import { expect, test } from './fixtures/drey';

const MAIN = `module.exports = { default: { activate(ctx) {
  ctx.ipc.handle('show', (folder) => ctx.files.show(folder).address);
  ctx.ipc.handle('bin', (file) => ctx.files.moveToBin(file));
} } };`;
const RENDERER = 'export default { activate(api) { globalThis.filesOutside = api.backend; } };';

interface Backend {
  invoke(method: string, payload: unknown): Promise<unknown>;
}

test.use({
  userDataPlugins: {
    'files-outside': {
      'plugin.json': JSON.stringify({ id: 'files-outside', name: 'Files outside', version: '1.0.0', requires: { sdk: '1.284' }, main: 'main.js', renderer: 'renderer.js' }),
      'main.js': MAIN,
      'renderer.js': RENDERER,
    },
  },
});

test('a plugin shows parts of a file outside the vaults and moves it into the bin', async ({ page, externalDir }) => {
  fs.mkdirSync(externalDir, { recursive: true });
  const file = path.join(externalDir, 'a clip.mp4');
  fs.writeFileSync(file, '0123456789');
  fs.writeFileSync(path.join(externalDir, '..', 'beside.txt'), 'private');
  const invoke = (method: string, payload: string): Promise<unknown> =>
    page.evaluate(([name, value]) => (globalThis as unknown as { filesOutside: Backend }).filesOutside.invoke(name!, value), [method, payload] as const);
  const read = (address: string, range?: string): Promise<[number, string]> =>
    page.evaluate(async ([url, wanted]) => {
      const answer = await fetch(url!, wanted === undefined ? {} : { headers: { range: wanted } });
      return [answer.status, await answer.text()] as [number, string];
    }, [address, range] as const);

  const address = String(await invoke('show', externalDir));
  expect(await read(`${address}a%20clip.mp4`, 'bytes=3-5')).toEqual([206, '345']);
  expect(await read(`${address}a%20clip.mp4`)).toEqual([200, '0123456789']);
  expect((await read(`${address}..%2Fbeside.txt`))[0]).toBe(404);

  expect(await invoke('bin', file)).toEqual({ binned: true });
  expect(fs.existsSync(file)).toBe(false);
});
