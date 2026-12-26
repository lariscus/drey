import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PdfReading, PdfWindow } from '../../shared/pdf-text';
import { lockedPdf, smallPdf, textAt } from '../../test-support/small-pdf';
import { PdfProcess } from './pdf-process';

const ALL: PdfWindow = { from: 1, pages: 50, chars: 100_000 };
const PROSE = 'a line of prose that is long enough';

let folder = '';
let script = '';
let pdfs: PdfProcess;

beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pdf-')));
  script = path.join(folder, 'pdf-program.js');
  // A dynamic import: this spec is CommonJS, the build script an ES module.
  const { bundlePdfProgram } = await import('../../scripts/bundle-pdf-program.mjs');
  await bundlePdfProgram(path.resolve(__dirname, '../..'), script);
  pdfs = new PdfProcess(script);
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

async function linesOf(bytes: Uint8Array, page = 0): Promise<readonly string[]> {
  const reading = await pdfs.read(bytes, ALL);
  return reading.kind === 'pages' ? reading.read[page]!.lines : [reading.fault];
}

const faultOf = (reading: PdfReading): string => (reading.kind === 'unreadable' ? reading.fault : 'pages');

describe('the text of a PDF', () => {
  it('comes page by page, with the title and the number of pages, and only the pages asked for', async () => {
    const book = smallPdf([['Äpfel für Straßen'], ['two'], ['three']], { title: 'Ein  Büchlein' });
    expect(await pdfs.read(book, ALL)).toEqual({
      kind: 'pages',
      count: 3,
      title: 'Ein Büchlein',
      read: [{ page: 1, lines: ['Äpfel für Straßen'] }, { page: 2, lines: ['two'] }, { page: 3, lines: ['three'] }],
    });
    expect(await pdfs.read(book, { from: 2, pages: 1, chars: 100 })).toMatchObject({ count: 3, read: [{ page: 2 }] });
    expect(await pdfs.read(book, { from: 1, pages: 50, chars: 20 })).toMatchObject({ read: [{ page: 1 }, { page: 2 }] });
  });

  it('keeps paragraphs apart, the cells of a line too, and joins what is written in pieces', async () => {
    const draws = [
      textAt(60, 780, 'First line'), textAt(60, 766, 'second line'), textAt(60, 730, 'New para'), textAt(107, 730, 'graph'), textAt(60, 716, 'its end'),
      textAt(60, 660, 'Total'), textAt(400, 660, '120 EUR'), textAt(60, 620, '\u00a8uber'),
    ].join('\n');
    expect(await linesOf(smallPdf([{ draws }]))).toEqual(['First line', 'second line', '', 'New paragraph', 'its end', '', 'Total   120 EUR', '', 'über']);
  });

  it('reads one column after the other, also where the file goes across both line by line', async () => {
    const rows = Array.from({ length: 12 }, (_, at) => at);
    const across = [textAt(60, 800, 'A heading that stands over both of the columns, from the left edge to the right one', 13), ...rows.flatMap((at) => [textAt(60, 760 - at * 14, `left ${at} ${PROSE}`), textAt(320, 760 - at * 14, `right ${at} ${PROSE}`)])];
    const lines = (await linesOf(smallPdf([{ draws: across.join('\n') }]))).filter((line) => line !== '');
    expect(lines[0]).toContain('A heading');
    expect(lines.slice(1)).toEqual([...rows.map((at) => `left ${at} ${PROSE}`), ...rows.map((at) => `right ${at} ${PROSE}`)]);
  });

  it('a page without text has no lines; its pictures are not read', async () => {
    const scan = smallPdf([{ draws: 'q 595 0 0 842 0 0 cm BI /W 1 /H 1 /CS /G /BPC 8 ID x EI Q' }]);
    expect(await pdfs.read(scan, ALL)).toEqual({ kind: 'pages', count: 1, read: [{ page: 1, lines: [] }] });
  });
});

describe('a file that is no friend', () => {
  it('says what is wrong with one that cannot be read', async () => {
    expect(faultOf(await pdfs.read(lockedPdf(), ALL))).toBe('password');
    expect(faultOf(await pdfs.read(Buffer.from('no PDF at all'), ALL))).toBe('damaged');
    expect(faultOf(await pdfs.read(Buffer.alloc(0), ALL))).toBe('damaged');
    expect(faultOf(await pdfs.read(Buffer.from('%PDF-1.7\n%%EOF'), ALL))).toBe('damaged');
  });

  it('reads one whose list of places is wrong', async () => {
    const wrong = smallPdf([['still here']]).toString('latin1').replace(/\d{10} 00000 n/g, '0000000007 00000 n');
    expect(await linesOf(Buffer.from(wrong, 'latin1'))).toEqual(['still here']);
  });

  it('runs no script of the file and gives its text no hidden characters', async () => {
    const catalog = '/OpenAction << /S /JavaScript /JS (while(true){}) >> /Names << /JavaScript << /Names [(a) << /S /JavaScript /JS (while(true){}) >>] >> >>';
    expect(await linesOf(smallPdf([['calm']], { catalog }))).toEqual(['calm']);
  });

  it('ends one that takes too much time or memory', async () => {
    const heavy = smallPdf([{ draws: Buffer.alloc(900 * 1024 * 1024, ' '), deflated: true }]);
    expect(heavy.length).toBeLessThan(2_000_000);
    expect(faultOf(await new PdfProcess(script, { ms: 30_000, megabytes: 400 }).read(heavy, ALL))).toBe('too-hard');
    const slow = smallPdf([{ draws: Buffer.from(`${textAt(60, 700, 'x')}\n`.repeat(2_000_000)), deflated: true }]);
    expect(faultOf(await new PdfProcess(script, { ms: 700, megabytes: 4096 }).read(slow, ALL))).toBe('too-hard');
  });

  it('is not opened when it is too large', async () => {
    expect(faultOf(await pdfs.read({ byteLength: 51 * 1024 * 1024 } as Uint8Array, ALL))).toBe('too-large');
  });
});

describe('the program that reads', () => {
  it('ends with the turn that asked, also one that still waits for its place', async () => {
    const slow = smallPdf([{ draws: Buffer.from(`${textAt(60, 700, 'x')}\n`.repeat(2_000_000)), deflated: true }]);
    const stop = new AbortController();
    const asked = [1, 2, 3].map(() => pdfs.read(slow, ALL, stop.signal));
    setTimeout(() => stop.abort(), 300);
    const ends = await Promise.allSettled(asked);
    expect(ends.map((end) => (end.status === 'rejected' ? (end.reason as Error).name : 'read'))).toEqual(['AbortError', 'AbortError', 'AbortError']);
    expect(await linesOf(smallPdf([['next']]))).toEqual(['next']);
  });

  it('may read no file but its own, start nothing and knows nothing of what starts it', async () => {
    vi.stubEnv('DREY_PDF_SECRET', 'x');
    const probe = path.join(folder, 'pdf-program-probe.js');
    fs.writeFileSync(
      probe,
      `const t = (f) => { try { return String(f()); } catch (e) { return e.code ?? e.name; } };
       const lines = [t(() => require('fs').readFileSync(${JSON.stringify(path.resolve('package.json'))})), t(() => require('fs').writeFileSync(${JSON.stringify(path.join(folder, 'x'))}, '')), t(() => require('child_process').spawnSync('node')), t(() => new Function('return 1')()), Object.keys(process.env).filter((name) => /^(APPDATA|DREY_PDF_SECRET)/i.test(name)).length + ' names'];
       process.stdout.write(JSON.stringify({ kind: 'pages', count: 1, read: [{ page: 1, lines }] }), () => process.exit(0));`,
    );
    expect(await new PdfProcess(probe).read(smallPdf([['x']]), ALL)).toMatchObject({ read: [{ lines: ['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED', 'EvalError', '0 names'] }] });
    vi.unstubAllEnvs();
  });

  it('that is not there, or says something else, is a failed reading', async () => {
    expect(faultOf(await new PdfProcess(path.join(folder, 'none.js')).read(smallPdf([['x']]), ALL))).toBe('failed');
  });
});
