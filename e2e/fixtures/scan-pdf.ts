import { deflateSync } from 'node:zlib';

/** The one picture of a page, packed as `filter` says. */
interface Page {
  readonly width: number;
  readonly height: number;
  readonly filter: string;
  readonly data: Buffer;
}

/** A page with lines like writing, `lines` of them. */
export function writtenPage(lines: number): Page {
  const [width, height] = [850, 1200];
  const grey = Buffer.alloc(width * height, 0xf4);
  for (let line = 0; line < lines; line++) {
    for (let y = 100 + line * 60; y < 118 + line * 60 && y < height; y++) {
      grey.fill(0x30, y * width + 90, y * width + 760 - ((line * 137) % 400));
    }
  }
  return { width, height, filter: '/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode', data: deflateSync(grey) };
}

/** A black page as a fax machine packs it, which only the decoders of PDF.js open: every line is the one bit "as above". */
export const FAXED_BLACK: Page = {
  width: 1600,
  height: 800,
  filter: '/ColorSpace/DeviceGray/BitsPerComponent 1/Decode[1 0]/Filter/CCITTFaxDecode/DecodeParms<</K -1/Columns 1600/Rows 800/EndOfBlock false>>',
  data: Buffer.alloc(100, 0xff),
};

/** A PDF as a scanner makes it: every page one picture, and no text. */
export function scanPdf(pages: readonly Page[]): Buffer {
  const parts: Buffer[] = [];
  const at: number[] = [];
  let length = 0;
  const add = (bytes: Buffer | string): void => {
    const part = Buffer.from(bytes as string, 'latin1');
    parts.push(part);
    length += part.length;
  };
  const object = (number: number, ...body: (Buffer | string)[]): void => {
    at[number] = length;
    [`${number} 0 obj\n`, ...body, '\nendobj\n'].forEach(add);
  };
  add('%PDF-1.4\n');
  object(1, '<</Type/Catalog/Pages 2 0 R>>');
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ')}]>>`);
  pages.forEach(({ width, height, filter, data }, index) => {
    const own = 3 + index * 3;
    const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
    object(own, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${own + 1} 0 R/Resources<</XObject<</I ${own + 2} 0 R>>>>>>`);
    object(own + 1, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
    object(own + 2, `<</Type/XObject/Subtype/Image/Width ${width}/Height ${height}${filter}/Length ${data.length}>>stream\n`, data, '\nendstream');
  });
  const table = length;
  const size = 3 + pages.length * 3;
  add(`xref\n0 ${size}\n0000000000 65535 f \n${at.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`);
  return Buffer.concat(parts);
}
