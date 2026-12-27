/**
 * A picture from a page the Assistant opened (ADR-0190): fetched under the rules of `web_fetch`, drawn anew, shown to a
 * model that sees and held for the note. The file of the site itself is kept nowhere.
 */
import { fetchPicture, type PageContent, type PagePicture, type SiteGate } from '../../packages/web-tools/src/index';
import type { ToolAnswer, ToolSpec } from '../../shared/llm';
import { FAULTS, lookedLine, lookedUrl, NO_ROOM, type LookSession, type MadePicture, type PictureMaker } from '../../shared/pictures';
import type { WebPicture } from '../../shared/vault-tools';
import { PICTURE_NOT_SHOWN, WEB_PICTURE_TOOL_NAME } from '../../shared/web-picture-tool';
import { OpenedPages, remember } from './opened-pages';
import { oneLine } from './shown-page';

export const WEB_PICTURE_SPEC: ToolSpec = {
  name: WEB_PICTURE_TOOL_NAME,
  description:
    'Look at one picture of a web page that web_fetch opened in this conversation. Without `picture` it lists the pictures of the page. You see the picture in this turn only, and what you ' +
    'read off it can be wrong. The answer also quotes what the page says about its author and licence.',
  again: true,
  parameters: {
    type: 'object',
    properties: {
      page: { type: 'string', description: 'Address of the page, as given to web_fetch.' },
      picture: { type: 'string', description: 'Address of the picture, as the page or the list names it.' },
    },
    required: ['page'],
  },
};

const MOST_HELD = 12;
const MOST_LISTED = 40;
const MOST_LINES = 8;
/** A line that may say whose picture it is. */
const ABOUT = /licen[cs]e|lizenz|copyright|©|\bCC[ -]BY\b|\bCC0\b|public domain|\b(?:photo|foto|picture|image|bild)\w*\s*(?::|by\b|von\b)/i;

/** A picture that stands on an opened page. */
export interface FoundPicture {
  readonly page: PageContent;
  readonly picture: PagePicture;
}

interface Held extends FoundPicture {
  readonly made: MadePicture;
  readonly at: Date;
}

export interface WebPicturesDeps {
  readonly sites: SiteGate;
  readonly opened: OpenedPages;
  readonly maker: PictureMaker & { show(picture: MadePicture): void };
  readonly now?: () => Date;
}

const listed = ({ address, words }: PagePicture): string => `${address}${words === '' ? '' : ` (${oneLine(words)})`}`;

/** The name of a picture as a step shows it: its site and its file, never what stands behind `?`. */
function nameOf(address: string): string {
  const { host, pathname } = new URL(address);
  return `${host}/${pathname.slice(pathname.lastIndexOf('/') + 1)}`.replace(/[\]\n]/g, '');
}

const keyOf = (chat: string, { page, picture }: FoundPicture): string => JSON.stringify([chat, page.address, picture.address]);

export class WebPictures {
  private readonly held = new Map<string, Held>();

  constructor(private readonly deps: WebPicturesDeps) {}

  /** The picture the arguments name, or what the model reads instead. */
  find(chat: string, args: Record<string, unknown>): FoundPicture | string {
    const page = this.deps.opened.of(chat, args['page']);
    if (page === null) {
      return 'Error: this conversation did not open that page, or Drey was started anew since. Open it with web_fetch first.';
    }
    const { pictures } = page;
    const said = typeof args['picture'] === 'string' ? args['picture'].trim() : '';
    const asked = said !== '' && URL.canParse(said, page.address) ? new URL(said, page.address).href : null;
    const picture = pictures.find(({ addresses }) => asked !== null && addresses.includes(asked));
    if (picture !== undefined) {
      return { page, picture };
    }
    const more = pictures.length > MOST_LISTED ? `\n[${pictures.length - MOST_LISTED} more]` : '';
    const list = pictures.length === 0 ? `${page.address} shows no picture that can be fetched.` : `${pictures.length} pictures on ${page.address}:\n${pictures.slice(0, MOST_LISTED).map(listed).join('\n')}${more}`;
    return said === '' ? list : `Error: that picture does not stand on ${page.address}, so nothing was fetched. ${list}`;
  }

  /** Fetches the picture and shows it to a model that sees; to another one it says that it was not shown. */
  async show(chat: string, found: FoundPicture, { look, signal }: { readonly look?: LookSession; readonly signal?: AbortSignal }): Promise<ToolAnswer> {
    const sight = look === undefined ? null : await look.sight(signal);
    const room = sight?.kind === 'sees' ? look!.room : null;
    const taken = room?.take(1);
    if (typeof taken === 'string') {
      return `Error: the picture was not shown: ${NO_ROOM[taken]}`;
    }
    let shown = false;
    try {
      const held = await this.hold(chat, found, signal);
      if (typeof held === 'string') {
        return held;
      }
      if (room === null) {
        return `${PICTURE_NOT_SHOWN}${sight?.kind === 'unknown' ? `it could not be found out whether ${look!.model} can see pictures (${sight.reason})` : `${look?.model ?? 'this model'} cannot see pictures`}. It was fetched and can be offered for a note, where the user sees it.${about(found)}`;
      }
      const small = await this.deps.maker.picture(async () => bytesOf(held.made), signal);
      if (small.kind === 'failed') {
        return `Error: the picture could not be shown: ${FAULTS[small.fault]}.`;
      }
      shown = true;
      const { attachment, width, height, hash } = small.picture;
      return {
        text: `The picture is shown to you after the answers of this round, at ${width} x ${height} pixels, in this turn only. What you read off it can be wrong: say that you read it off a picture.${about(found)}\n${lookedLine({ vaultId: 'web', path: nameOf(found.picture.address), hashes: [hash] })}`,
        pictures: [attachment],
      };
    } finally {
      room?.giveBack(shown ? 0 : 1);
    }
  }

  /** A picture this chat fetched, as a note takes it; null: it fetched none like that. */
  fetched(chat: string, args: Record<string, unknown>): WebPicture | null {
    const found = this.find(chat, args);
    const held = typeof found === 'string' ? undefined : this.held.get(keyOf(chat, found));
    if (held === undefined) {
      return null;
    }
    const { made, page, at } = held;
    const said = page.lines.join(' ').replace(/\s+/g, ' ');
    return {
      bytes: bytesOf(made),
      ext: made.attachment.mediaType === 'image/png' ? 'png' : 'jpg',
      page: page.address,
      at,
      says: (words) => saysWords(said, words),
      closed: async () => {
        const rulings = await Promise.all([page.address, held.picture.address].map((address) => this.deps.sites.checkTab(address)));
        return rulings.flatMap((ruling) => ('refused' in ruling ? [ruling.refused] : []))[0] ?? null;
      },
      show: () => {
        this.deps.maker.show(made);
        return lookedUrl({ vaultId: 'web', path: nameOf(held.picture.address), hashes: [made.hash] }, 0);
      },
    };
  }

  private async hold(chat: string, found: FoundPicture, signal: AbortSignal | undefined): Promise<Held | string> {
    const key = keyOf(chat, found);
    const before = this.held.get(key);
    if (before !== undefined) {
      return before;
    }
    const fetched = await fetchPicture(found.picture.address, this.deps.sites, signal);
    if ('error' in fetched) {
      return fetched.error;
    }
    const made = await this.deps.maker.kept(async () => fetched, signal);
    if (made.kind === 'failed') {
      return `Error: the picture could not be opened: ${made.fault === 'no-picture' ? 'it is no PNG, JPEG, GIF or WebP, or it is damaged' : FAULTS[made.fault]}.`;
    }
    const held = { ...found, made: made.picture, at: this.deps.now?.() ?? new Date() };
    remember(this.held, key, held, MOST_HELD);
    return held;
  }
}

const bytesOf = ({ attachment }: MadePicture): Uint8Array => new Uint8Array(Buffer.from(attachment.base64, 'base64'));

/** What the page says that may name the author and the licence, word for word. */
function about({ page, picture }: FoundPicture): string {
  const lines = page.lines.filter((line) => ABOUT.test(line)).slice(0, MOST_LINES).map(oneLine);
  const words = picture.words === '' ? '' : `\nThe page's words for it: ${oneLine(picture.words)}`;
  return `${words}\n${lines.length === 0 ? 'The page says nothing about an author or a licence.' : `Lines of the page that may name author and licence:\n${lines.join('\n')}`}`;
}

/** Whether the page says exactly these words, and not only a piece of one. */
function saysWords(text: string, words: string): boolean {
  const said = words.replace(/\s+/g, ' ').trim();
  for (let at = said === '' ? -1 : text.indexOf(said); at >= 0; at = text.indexOf(said, at + 1)) {
    const [before, after] = [text[at - 1] ?? ' ', text[at + said.length] ?? ' '];
    if (!(isWord(before) && isWord(said[0]!)) && !(isWord(after) && isWord(said.at(-1)!))) {
      return true;
    }
  }
  return false;
}

const isWord = (one: string): boolean => /[\p{L}\p{N}]/u.test(one);
