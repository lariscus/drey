import { Terminal, type IBufferRange } from '@xterm/xterm';
import type { TerminalSearchResults } from '../../../shared/plugin-api/renderer';
import type { PatternRequest } from './pattern-matcher';
import { PatternMatcher } from './pattern-matcher';
import { TerminalSearch } from './terminal-search';

const COLS = 40;

/** A real terminal that is not on the page: only its selection, which needs one, is kept here. */
function setup(scrollback = 20_000) {
  const term = new Terminal({ allowProposedApi: true, cols: COLS, rows: 10, scrollback });
  let selection: IBufferRange | undefined;
  let rowsRead = 0;
  const buffer = term.buffer.active;
  const getLine = buffer.getLine.bind(buffer);
  buffer.getLine = (row) => (rowsRead++, getLine(row));
  const port = {
    cols: COLS,
    rows: 10,
    options: {},
    buffer: { active: buffer, onBufferChange: term.buffer.onBufferChange },
    registerMarker: (offset?: number) => term.registerMarker(offset),
    registerDecoration: () => undefined,
    onWriteParsed: term.onWriteParsed,
    onResize: term.onResize,
    scrollLines: () => undefined,
    clearSelection: () => (selection = undefined),
    getSelectionPosition: () => selection,
    select: (x: number, y: number, size: number) => (selection = { start: { x, y }, end: { x: x + size, y } }),
  };
  const colours = { matchBackground: '#ffffff', matchOverviewRuler: '#ffffff', activeMatchBackground: '#ffffff', activeMatchBorder: '#ffffff', activeMatchColorOverviewRuler: '#ffffff' };
  const search = new TerminalSearch(port as unknown as Terminal, () => colours, () => ({}));
  const told: TerminalSearchResults[] = [];
  search.onResults((results) => told.push(results));
  return {
    search,
    told,
    port,
    write: (text: string) => new Promise<void>((done) => term.write(text, done)),
    next: () => vi.waitFor(() => (expect(told.length).toBeGreaterThan(0), told.splice(0).at(-1)!), { timeout: 10_000 }),
    selected: () => selection?.start,
    rowsRead: () => rowsRead,
  };
}

describe('search in a terminal', () => {
  it('renews the number after output and leaves the selection to the owner', async () => {
    const { search, port, write, next, selected } = setup();
    await write('error one\r\nwarn two\r\n');
    search.find('previous', 'error');
    expect(await next()).toEqual({ count: 1, index: 0, more: false });
    expect(selected()).toEqual({ x: 0, y: 0 });

    port.clearSelection();
    await write('error three\r\n');
    expect(await next()).toEqual({ count: 2, index: null, more: false });
    expect(selected()).toBeUndefined();
    port.select(3, 1, 4);
    await write('error four\r\n');
    expect(await next()).toEqual({ count: 3, index: null, more: false });
    expect(selected()).toEqual({ x: 3, y: 1 });
    search.dispose();
  });

  it('reads each row of a very long line once, and a newer search ends the older', async () => {
    const { search, told, write, next, rowsRead } = setup();
    const rows = 2_500;
    await write('0123456789'.repeat((rows * COLS) / 10));
    search.find('previous', 'nothing');
    expect((await next()).count).toBe(0);
    expect(rowsRead()).toBeLessThan(rows * 1.1);
    search.find('previous', '9');
    search.find('previous', '9012');
    expect(await next()).toMatchObject({ count: 1000, more: true });
    expect(told).toEqual([]);
    search.dispose();
  });

  it('finds a word over the end of a row, past wide characters', async () => {
    const { search, write, next, selected } = setup();
    await write(`${'漢'.repeat(18)}abcd漢efgh`);
    search.find('previous', 'd漢e');
    expect((await next()).count).toBe(1);
    expect(selected()).toEqual({ x: 39, y: 0 });
    search.dispose();
  });
});

describe('a pattern that takes for ever', () => {
  it('is stopped with its worker', async () => {
    vi.useFakeTimers();
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: (_: unknown) => undefined };
    const matcher = new PatternMatcher(() => worker as unknown as Worker);
    const answer = matcher.match({ texts: ['aaa'], query: { term: '(a+)+b', caseSensitive: false, regex: true, wholeWord: false }, most: 1 } satisfies PatternRequest);
    worker.onmessage({ data: 'ready' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await answer).toBe('slow');
    expect(worker.terminate).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
