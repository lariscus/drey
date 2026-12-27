/** Small PDFs for specs, written here byte by byte, sound ones and broken ones. */
import { deflateSync } from 'node:zlib';

/** One page: its lines from top to bottom, or the drawing commands themselves. `fonts`: more of them than `/F1`; `over-runs`: the bytes are runs already (`/RunLengthDecode`), deflated once more; `laid`: what lies over the page, such as {@link fieldAt}. */
export type SmallPage = readonly string[] | { readonly draws: string | Buffer; readonly deflated?: true | 'over-runs'; readonly fonts?: string; readonly laid?: readonly string[] };

export interface SmallPdf {
  readonly title?: string;
  /** Entries of the document's catalog, such as an `/OpenAction`. */
  readonly catalog?: string;
  /** Entries of the trailer, such as `/Encrypt`. */
  readonly trailer?: string;
}

/** Text in the characters of Windows, with an octal number for each that is not plain. */
const literal = (text: string): string =>
  [...Buffer.from(text, 'latin1')].map((code) => (code < 32 || code > 126 || code === 40 || code === 41 || code === 92 ? `\\${code.toString(8).padStart(3, '0')}` : String.fromCharCode(code))).join('');

/** One piece of text at a place, `y` counted from the bottom of the page as PDF does. */
export const textAt = (x: number, y: number, text: string, size = 11): string => `BT /F1 ${size} Tf ${x} ${y} Td (${literal(text)}) Tj ET`;

/** A field of a form in the frame `[left, bottom, right, top]`; `entries` say its kind and its value. */
export const fieldAt = (rect: readonly number[], entries: string): string => `<< /Type /Annot /Subtype /Widget /F 4 /Rect [${rect.join(' ')}] /DA (/Helv 11 Tf 0 g) ${entries} >>`;

function contentOf(page: SmallPage): { readonly bytes: Buffer; readonly entries: string } {
  if ('draws' in page) {
    const bytes = Buffer.from(page.draws);
    return page.deflated === undefined ? { bytes, entries: '' } : { bytes: deflateSync(bytes, { level: 9 }), entries: `/Filter [/FlateDecode ${page.deflated === true ? '' : '/RunLengthDecode'}] ` };
  }
  return { bytes: Buffer.from(page.map((line, at) => textAt(60, 780 - at * 14, line)).join('\n')), entries: '' };
}

export function smallPdf(pages: readonly SmallPage[], { title, catalog = '', trailer = '' }: SmallPdf = {}): Buffer {
  const kids = pages.map((_, at) => `${4 + at * 2} 0 R`).join(' ');
  const objects: Buffer[] = [
    Buffer.from(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`),
    Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
  ];
  for (const [at, page] of pages.entries()) {
    const { bytes, entries } = contentOf(page);
    const { fonts = '', laid = [] } = 'draws' in page ? page : {};
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R ${fonts} >> >> /Annots [${laid.join(' ')}] /Contents ${5 + at * 2} 0 R >>`));
    objects.push(Buffer.concat([Buffer.from(`<< ${entries}/Length ${bytes.length} >>\nstream\n`), bytes, Buffer.from('\nendstream')]));
  }
  if (title !== undefined) {
    objects.push(Buffer.from(`<< /Title (${literal(title)}) >>`));
  }
  return assembled(objects, `${title === undefined ? '' : `/Info ${objects.length} 0 R `}${trailer}`);
}

function assembled(objects: readonly Buffer[], trailer: string): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.7\n')];
  let at = parts[0]!.length;
  const places = objects.map((object, index) => {
    const start = at;
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
    parts.push(part);
    at += part.length;
    return `${String(start).padStart(10, '0')} 00000 n \n`;
  });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}

/** Protected with a password nobody knows. */
export const lockedPdf = (): Buffer =>
  smallPdf([['secret']], {
    trailer: `/ID [<${'00'.repeat(16)}> <${'00'.repeat(16)}>] /Encrypt << /Filter /Standard /V 1 /R 2 /P -4 /O <${'11'.repeat(32)}> /U <${'22'.repeat(32)}> >>`,
  });
