import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PDF_MAX_BYTES, type PdfReading, type PdfWindow } from '../../shared/pdf-text';
import { fieldAt, lockedPdf, smallPdf, textAt } from '../../test-support/small-pdf';
import type { FileLimits } from '../file-program/file-limits';
import { FileProcess } from '../file-program/file-process';

const ALL: PdfWindow = { from: 1, pages: 50, chars: 100_000 };
const PROSE = 'a line of prose that is long enough';

const programOf = (script: string, limits?: FileLimits): FileProcess<PdfWindow, PdfReading> => new FileProcess(script, PDF_MAX_BYTES, limits);

const repoRoot = path.resolve(__dirname, '../..');

/** A dynamic import: this spec is CommonJS, the build script an ES module. */
async function bundle(outfile: string, instead?: Readonly<Record<string, string>>): Promise<void> {
  const { bundlePdfProgram } = await import('../../scripts/bundle-pdf-program.mjs');
  await bundlePdfProgram(repoRoot, outfile, instead);
}

let folder = '';
let script = '';
let pdfs: FileProcess<PdfWindow, PdfReading>;

beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pdf-')));
  script = path.join(folder, 'pdf-program.js');
  await bundle(script);
  pdfs = programOf(script);
});

afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

async function linesOf(bytes: Uint8Array, page = 0): Promise<readonly string[]> {
  const reading = await pdfs.read(bytes, ALL);
  return reading.kind === 'pages' ? reading.read[page]!.lines : [reading.fault];
}

const faultOf = (reading: PdfReading): string => (reading.kind === 'unreadable' ? reading.fault : 'pages');

describe('the text of a PDF', () => {
  it('comes page by page, with the title and the number of pages, and only the pages asked for', async () => {
    const book = smallPdf([['Äpfel für Straßen'], ['two'], ['three']], { title: 'Ein  "Büch[lein]"\n' });
    expect(await pdfs.read(book, ALL)).toEqual({
      kind: 'pages',
      count: 3,
      title: 'Ein Büch lein',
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

  it('has what was filled into a form behind the words it belongs to, ticks and choices too', async () => {
    const draws = [
      textAt(60, 780, 'Amount due:'), textAt(300, 780, 'Date:'), textAt(60, 750, 'I agree'), textAt(160, 750, 'I do not'), textAt(60, 720, 'Room'),
      textAt(60, 690, 'Remarks'), textAt(60, 600, 'Thank you.'),
    ].join('\n');
    const laid = [
      fieldAt([60, 640, 400, 684], '/FT /Tx /Ff 4096 /V (late arrival\\nno pets)'),
      fieldAt([130, 775, 260, 791], '/FT /Tx /V (1200 EUR)'),
      fieldAt([340, 775, 460, 791], '/FT /Tx /V (2027-01-05)'),
      fieldAt([44, 748, 56, 760], '/FT /Btn /V /Yes /AS /Yes /AP << /N << /Yes null /Off null >> >>'),
      fieldAt([144, 748, 156, 760], '/FT /Btn /AS /Off /AP << /N << /Yes null /Off null >> >>'),
      fieldAt([130, 715, 260, 731], '/FT /Ch /Ff 131072 /V (d) /Opt [[(s) (Single room)] [(d) (Double room)]]'),
      fieldAt([400, 20, 500, 36], '/FT /Tx /F 2 /V (hidden)'),
      '<< /Type /Annot /Subtype /FreeText /F 4 /Rect [60 560 300 580] /DA (/Helv 11 Tf 0 g) /Contents (typed over the page) >>',
    ];
    expect((await linesOf(smallPdf([{ draws, laid }]))).filter((line) => line !== '')).toEqual([
      'Amount due:   1200 EUR   Date:   2027-01-05', '[x]   I agree   [ ]   I do not', 'Room   Double room', 'Remarks', 'late arrival', 'no pets', 'Thank you.', 'typed over the page',
    ]);
  });

  it('says that a font needs a table of characters Drey does not have, on a page beside readable text too', async () => {
    const fonts = '/F9 << /Type /Font /Subtype /Type0 /BaseFont /Ryumin-Light /Encoding /UniJIS-UTF16-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /Ryumin-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 4 >> /DW 1000 >>] >>';
    const japanese = 'BT /F9 12 Tf 60 700 Td <65E5672C8A9E> Tj ET';
    expect(await pdfs.read(smallPdf([{ draws: japanese, fonts }]), ALL)).toMatchObject({ unreadCharacters: true, read: [{ lines: [] }] });
    expect(await pdfs.read(smallPdf([{ draws: `${textAt(60, 740, 'Tokyo')} ${japanese}`, fonts }]), ALL)).toMatchObject({ unreadCharacters: true, read: [{ lines: ['Tokyo'] }] });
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

  it('ends one that takes too much time or memory, in a buffer or in the heap', async () => {
    const heavy = smallPdf([{ draws: Buffer.alloc(900 * 1024 * 1024, ' '), deflated: true }]);
    expect(heavy.length).toBeLessThan(2_000_000);
    expect(faultOf(await programOf(script, { ms: 30_000, megabytes: 400 }).read(heavy, ALL))).toBe('too-hard');
    // Unpacked by PDF.js itself in one go, so that no timer runs meanwhile: 1.5 GB of spaces, 128 for each two bytes.
    const runs = smallPdf([{ draws: Buffer.alloc(24 * 1024 * 1024, Buffer.from([129, 32])), deflated: 'over-runs' }]);
    expect(faultOf(await programOf(script, { ms: 60_000, megabytes: 400 }).read(runs, ALL))).toBe('too-hard');
    const slow = smallPdf([{ draws: Buffer.from(`${textAt(60, 700, 'x')}\n`.repeat(2_000_000)), deflated: true }]);
    expect(faultOf(await programOf(script, { ms: 700, megabytes: 4096 }).read(slow, ALL))).toBe('too-hard');
    expect(faultOf(await programOf(script, { ms: 60_000, megabytes: 250 }).read(slow, ALL))).toBe('too-hard');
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

  it('may read no file but its own, start nothing and knows nothing of what starts it, asked from the place of PDF.js itself', async () => {
    vi.stubEnv('DREY_PDF_SECRET', 'x');
    // In a folder of its own: the program may read what lies beside it.
    const away = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pdf-probe-'));
    const probe = path.join(away, 'probe.mjs');
    fs.copyFileSync(path.join(repoRoot, 'test-support', 'pdf-probe.mjs'), probe);
    fs.writeFileSync(path.join(away, 'note.md'), 'his own words');
    const probed = path.join(folder, 'probed.js');
    await bundle(probed, { 'pdfjs-dist/legacy/build/pdf.mjs': probe });
    const reading = await programOf(probed).read(Buffer.from(path.join(away, 'note.md')), ALL);
    fs.rmSync(away, { recursive: true, force: true });
    vi.unstubAllEnvs();
    expect(reading).toMatchObject({
      read: [{ lines: ['read: ERR_ACCESS_DENIED', 'write: ERR_ACCESS_DENIED', 'program: ERR_ACCESS_DENIED', 'code: EvalError', 'thread: ERR_ACCESS_DENIED', 'thread without its rights: ERR_ACCESS_DENIED', 'names: 0', 'way out: undefined'] }],
    });
  });

  it('that is not there, or says something else, is a failed reading', async () => {
    expect(faultOf(await programOf(path.join(folder, 'none.js')).read(smallPdf([['x']]), ALL))).toBe('failed');
  });
});
