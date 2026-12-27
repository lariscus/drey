import { crc32, deflateSync } from 'node:zlib';

/** 64 x 32 points, the left half black. */
const HALF_BLACK = Buffer.from(
    '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAA0JCgsKCA0LCwsPDg0QFCEVFBISFCgdHhghMCoyMS8qLi00O0tANDhHOS0uQllCR05QVFVUMz9dY1xSYktTVFH/' +
    '2wBDAQ4PDxQRFCcVFSdRNi42UVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVFRUVH/wAARCAAgAEADASIAAhEBAxEB/8QA' +
    'HwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK' +
    'FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXG' +
    'x8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAEC' +
    'AxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOE' +
    'hYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDzCiiigAoo' +
    'ooA+naKKKACiiigD5iooooAKKKKAPp2iiigAooooA//Z',
  'base64',
);

/** What a camera writes into a photo: that it was held upright, and its name and place as far as a test needs them. */
export const CAMERA = 'Cam 56.95N 9.02E';

/** A photo as a camera writes it: the file lies on its side, and says so. Upright it is 32 x 64 points, black above. */
export function photo(): Buffer {
  const name = Buffer.from(`${CAMERA}\0`);
  const tiff = Buffer.alloc(38);
  tiff.write('II*\0');
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  // Make (text, after the table), then orientation 6: turn by 90 degrees to the right.
  tiff.set([0x0f, 0x01, 2, 0, name.length, 0, 0, 0, 38, 0, 0, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0], 10);
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), tiff, name]);
  const head = Buffer.from([0xff, 0xe1, 0, 0]);
  head.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([HALF_BLACK.subarray(0, 2), head, exif, HALF_BLACK.subarray(2)]);
}

/** A PNG of rows that each begin with the byte of their filter; `kind`: its depth and its colours. */
function pngOf([width, height]: readonly [number, number], kind: readonly [number, number], rows: Buffer, says = ''): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([...kind, 0, 0, 0], 8);
  const text = says === '' ? [] : [chunk('tEXt', Buffer.from(`Comment\0${says}`))];
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...text, chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** A PNG of a few KB that says it is `side` points long and high. */
export const hugePng = (side: number): Buffer => pngOf([side, side], [1, 0], Buffer.alloc((side / 8 + 1) * side));

type Colour = readonly [number, number, number];

/** The colour of one point of the harbour: water, a quay with three houses, a boat, the sun. */
function harbourAt(x: number, y: number): Colour {
  const house = ([[150, 240, 168], [315, 420, 215], [515, 590, 70]] as const).findIndex(([from, to]) => x >= from && x < to && y >= 310 && y < 445);
  if (house >= 0) {
    return ([[168, 68, 56], [216, 200, 162], [68, 104, 140]] as const)[house]!;
  }
  if (y >= 445 && y < 480 && x < 720) {
    return [112, 92, 76];
  }
  if ((x >= 1000 && x < 1008 && y >= 220 && y < 530) || (y >= 530 && y < 600 && x > 880 + (y - 530) / 2 && x < 1150 - (y - 530) / 2)) {
    return [240, 238, 230];
  }
  if (x >= 1012 && y >= 230 && y < 520 && x - 1012 < (y - 230) / 2.4) {
    return [252, 248, 240];
  }
  if ((x - 1250) ** 2 + (y - 330) ** 2 < 60 ** 2) {
    return [248, 224, 172];
  }
  return y < 450 ? [140 + y / 6, 178 + y / 20, 208 - y / 16] : [76, 118, 146];
}

/** The picture of a harbour as a PNG that says in a text where it was made. */
export function harbourPng(says: string): Buffer {
  const [width, height] = [1600, 750];
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rows.set(harbourAt(x, y), y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  return pngOf([width, height], [8, 2], rows, says);
}

/** A PDF with one line in Japanese that brings neither the font nor the table of characters it names. */
export function japanesePdf(table: string): Buffer {
  const text = 'BT /F 64 Tf 60 700 Td <65E5672C8A9E> Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Count 1/Kids[3 0 R]>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>',
    `<</Length ${text.length}>>stream\n${text}\nendstream`,
    `<</Type/Font/Subtype/Type0/BaseFont/HeiseiMin-W3/Encoding/${table}/DescendantFonts[6 0 R]>>`,
    '<</Type/Font/Subtype/CIDFontType0/BaseFont/HeiseiMin-W3/CIDSystemInfo<</Registry(Adobe)/Ordering(Japan1)/Supplement 2>>/FontDescriptor 7 0 R/DW 1000>>',
    '<</Type/FontDescriptor/FontName/HeiseiMin-W3/Flags 6/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>',
  ];
  let file = '%PDF-1.4\n';
  const at = objects.map((body, index) => {
    const offset = file.length;
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const size = objects.length + 1;
  return Buffer.from(`${file}xref\n0 ${size}\n0000000000 65535 f \n${at.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${size}/Root 1 0 R>>\nstartxref\n${file.length}\n%%EOF`, 'latin1');
}
