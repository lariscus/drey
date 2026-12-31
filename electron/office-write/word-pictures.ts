/** The pictures of a new Word document: loaded before it is written, each once in the file. */
import type { ImageEmbed } from '../../shared/image-embed';
import { pictureSize } from '../pictures';
import { xmlText, type Part, type Relations } from './parts';

/** The unit of drawings: 9525 to a point of the screen, 360000 to a centimetre. */
const PER_PIXEL = 9525;
const [WIDEST, HIGHEST] = [16 * 360_000, 23 * 360_000];
const KINDS: readonly string[] = ['png', 'jpeg', 'gif'];
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';

interface Loaded {
  readonly bytes: Uint8Array;
  readonly kind: string;
  readonly width: number;
  readonly height: number;
  readonly file: string;
}

function readable(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

export class WordPictures {
  private readonly loaded = new Map<string, Loaded>();
  private count = 0;

  /** `left` hears of each picture that is not put in. */
  async load(addresses: readonly string[], picture: (address: string) => Promise<Uint8Array | null>, left: Set<string>): Promise<void> {
    for (const address of new Set(addresses)) {
      const web = /^(?:https?|data):/i.test(address);
      const bytes = web ? null : await picture(address);
      const size = bytes === null ? null : pictureSize(bytes);
      if (bytes === null || size === null || !KINDS.includes(size.kind) || size.width === 0 || size.height === 0) {
        const name = address.startsWith('data:') ? 'a picture written into the note' : `the picture ${readable(address)}`;
        left.add(`${name} is missing${web ? ', for Drey fetches none from the web' : bytes === null ? ', it could not be read' : ', only PNG, JPEG and GIF can be put in'}`);
        continue;
      }
      this.loaded.set(address, { bytes, ...size, file: `picture${this.loaded.size + 1}.${size.kind}` });
    }
  }

  parts(): Part[] {
    return [...this.loaded.values()].map(({ file, bytes }) => ({ name: `word/media/${file}`, data: bytes }));
  }

  /** The run that shows it; null: it is not in the document. */
  run(address: string, { alt, width, height }: ImageEmbed, relations: Relations): string | null {
    const picture = this.loaded.get(address);
    if (picture === undefined) {
      return null;
    }
    const wide = (width ?? picture.width) * PER_PIXEL;
    const high = height === null ? (wide * picture.height) / picture.width : height * PER_PIXEL;
    const fit = Math.min(1, WIDEST / wide, HIGHEST / high);
    const [cx, cy] = [wide, high].map((side) => Math.max(1, Math.round(side * fit)));
    this.count += 1;
    const named = `id="${this.count}" name="Picture ${this.count}" descr="${xmlText(alt)}"`;
    return (
      `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr ${named}/>` +
      `<a:graphic xmlns:a="${DRAWING}/main"><a:graphicData uri="${DRAWING}/picture"><pic:pic xmlns:pic="${DRAWING}/picture"><pic:nvPicPr><pic:cNvPr ${named}/><pic:cNvPicPr/></pic:nvPicPr>` +
      `<pic:blipFill><a:blip r:embed="${relations.add('image', `media/${picture.file}`)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
      `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    );
  }
}
