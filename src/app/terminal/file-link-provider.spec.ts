// @vitest-environment jsdom
import { Terminal, type ILink } from '@xterm/xterm';
import { fileLinkProvider } from './file-link-provider';

describe('file links of a terminal', () => {
  it('underlines a path that the end of a row cuts in two, from whichever of its rows the pointer is on', async () => {
    const term = new Terminal({ allowProposedApi: true, cols: 12, rows: 5 });
    await new Promise<void>((done) => term.write('see src/deep/name.ts:7 end', done));
    const opened: string[] = [];
    const provider = fileLinkProvider(term, async ({ path, line }) => (path === 'src/deep/name.ts' ? () => void opened.push(`${path}@${line}`) : null));
    const linksOf = (row: number) => new Promise<ILink[] | undefined>((done) => provider.provideLinks(row, done));
    for (const row of [1, 2]) {
      const [link] = (await linksOf(row))!;
      expect(link!.text).toBe('src/deep/name.ts:7');
      expect(link!.range).toEqual({ start: { x: 5, y: 1 }, end: { x: 10, y: 2 } });
      link!.activate(new MouseEvent('mouseup'), link!.text);
      expect(opened).toEqual([]);
    }
    (await linksOf(2))![0]!.activate(new MouseEvent('mouseup', { ctrlKey: true }), '');
    expect(opened).toEqual(['src/deep/name.ts@7']);
  });
});
