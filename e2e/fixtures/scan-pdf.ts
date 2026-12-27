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

/** `writtenPage(14)` as a fax machine packs it (group 4, by the encoder of Windows), which only the decoders of PDF.js open. */
export const FAXED_PAGE: Page = {
  width: 850,
  height: 1200,
  filter: '/ColorSpace/DeviceGray/BitsPerComponent 1/Filter/CCITTFaxDecode/DecodeParms<</K -1/Columns 850/Rows 1200>>',
  data: Buffer.from(
      '////////////////87JgSgaP////////H//////87JgbA2f///////+P//////52TA0D////////+P//////52TAlBn////////8f//////zsmBsCf//////' +
      '/+P//////52TA0X////////j//////+dkwJQv////////j//////+dkwNQZ/////////H//////87JgZgcf///////+P//////52TA2gtf///////+P/////' +
      '/52TA1Ak////////8f//////zsmBmG3////////4///////nZMDaCl////////4///////nZMDUG3////////x//////////////////////////////////' +
      '////////////////wAQAQA==',
    'base64',
  ),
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
