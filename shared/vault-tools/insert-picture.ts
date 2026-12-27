/**
 * `vault_insert_picture`: a picture this conversation fetched from a web page goes into a note, after the owner has seen
 * it with everything that is written with it and pressed *Insert* (ADR-0190). The model words the caption; where the
 * picture is from and when it was fetched is written by Drey, author and licence only as the page itself says them.
 */
import { splitSections } from '../heading-sections';
import type { AskForPicture, WebPictureQuestion } from '../plugin-api/web-pictures';
import { canCarryReview } from '../review';
import { currentText } from './current-text';
import { VAULT_ONE } from './defs';
import { nobodyToAsk } from './foreign';
import { captionOf, dayOf, oneLineOf, sourceLine } from './picture-line';
import type { ScopedVault } from './scope';
import { fail, NO_VAULT, ok, refuse, type McpToolDef, type McpToolResult } from './types';
import { commit } from './write-commit';
import { raceSignal, refuseWrite, type WriteContext } from './write-context';

/** A fetched picture of a web page: drawn anew, never the file of the site. */
export interface WebPicture {
  readonly bytes: Uint8Array;
  readonly ext: 'png' | 'jpg';
  /** The address of the page it stands on. */
  readonly page: string;
  readonly at: Date;
  /** Whether the page says exactly these words. */
  says(words: string): boolean;
  /** Why nothing of this page may be written any more; null: it may. */
  closed(): Promise<string | null>;
  /** Lets the window show it, under the address this answers. */
  show(): string;
}

/** What a call needs to offer a picture for a note: what its conversation fetched, and the owner who sees it. */
export interface PictureInsert {
  fetched(args: Record<string, unknown>): WebPicture | null;
  readonly ask: AskForPicture;
}

export const VAULT_INSERT_PICTURE: McpToolDef = {
  name: 'vault_insert_picture',
  description:
    'Put a picture of a web page into an existing note, only when the user asked for a picture there, never by yourself and never in a report. Look at it with web_picture first. The user sees the ' +
    'picture and what is written with it, and decides; the call waits for him. Drey stores the picture beside the note and writes the page and the date under it, so write no source yourself.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Vault-relative path of the note.' },
      heading: { type: 'string', description: 'Heading of the section it goes to the end of, as it stands in the note. Without it: the end of the note.' },
      page: { type: 'string', description: 'Address of the page, as given to web_picture.' },
      picture: { type: 'string', description: 'Address of the picture, as given to web_picture.' },
      caption: { type: 'string', description: 'What it shows, one short sentence in the language of the note.' },
      author: { type: 'string', description: 'Who made it, word for word as the page says. Leave it out when the page does not say.' },
      licence: { type: 'string', description: 'Its licence, word for word as the page says. Leave it out when the page does not say.' },
      vault: VAULT_ONE,
    },
    required: ['path', 'page', 'picture', 'caption'],
  },
};

const MOST_CAPTION = 200;
const MOST_NAME = 120;
const fold = (heading: string): string => heading.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();

interface Place {
  /** Index of the line the picture goes before. */
  readonly line: number;
  readonly heading?: string;
}

/** The end of the section's own text, before the next heading of any level; an `Error:` text where the note has none or several such headings. */
function placeIn(text: string, path: string, asked: unknown): Place | string {
  const wanted = typeof asked === 'string' ? fold(asked) : '';
  if (wanted === '') {
    return { line: text.split('\n').length };
  }
  const sections = splitSections(text);
  const found = sections.flatMap((section, at) => (section.level > 0 && fold(section.heading) === wanted ? [at] : []));
  if (found.length !== 1) {
    const headings = sections.filter(({ level }) => level > 0).map(({ heading }) => `"${heading}"`);
    return found.length === 0
      ? `Error: ${path} has no heading "${String(asked).trim()}". Its headings: ${headings.join(', ') || 'none'}.`
      : `Error: ${path} has several headings "${String(asked).trim()}", so the place is not clear. Nothing was inserted. Ask the user, or leave the heading out for the end of the note.`;
  }
  const next = sections[found[0]! + 1];
  return { line: next === undefined ? text.split('\n').length : next.line - 1, heading: sections[found[0]!]!.heading };
}

/** `text` with `block` before the line, one empty line around it. */
function withBlock(text: string, line: number, block: string): string {
  const lines = text.split('\n');
  const before = lines.slice(0, line).join('\n').trimEnd();
  const after = lines.slice(line).join('\n');
  return `${before}${before === '' ? '' : '\n\n'}${block}\n${after === '' ? '' : `\n${after}`}`;
}

/** What the page itself says; undefined where the model named something else, or nothing. */
const saidByPage = (picture: WebPicture, words: unknown): string | undefined => {
  const said = oneLineOf(words, MOST_NAME);
  return said !== '' && picture.says(said) ? said : undefined;
};

/** The page as it is read: its site and path, without what stands behind `?`. */
function siteOf(page: string): string {
  const { host, pathname } = new URL(page);
  return `${host}${pathname === '/' ? '' : pathname}`;
}

export async function insertPicture(ctx: WriteContext, port: PictureInsert, args: Record<string, unknown>): Promise<McpToolResult> {
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
  const refused = await refusedPlace(ctx, vault, path);
  if (refused !== null) {
    return refused;
  }
  const file = vault.id === NO_VAULT || !canCarryReview(path) ? null : await currentText(ctx.deps, vault.id, path);
  if (file === null) {
    return fail(`Error: there is no file "${path}" a picture can go into: it takes a saved Markdown note.`);
  }
  const picture = port.fetched(args);
  if (picture === null) {
    return fail('Error: this conversation has not fetched that picture. Look at it with web_picture first, with the same `page` and `picture`.');
  }
  const caption = captionOf(args['caption'], MOST_CAPTION);
  const place = placeIn(file.text, path, args['heading']);
  if (caption === '' || typeof place === 'string') {
    return fail(typeof place === 'string' ? place : 'Error: vault_insert_picture needs `caption`: what the picture shows, in words and without an address.');
  }
  if (ctx.deps.mayAsk?.() === false) {
    return refuse(nobodyToAsk(ctx.scope.foreignSources));
  }
  const [author, licence] = [saidByPage(picture, args['author']), saidByPage(picture, args['licence'])];
  const question: WebPictureQuestion = {
    picture: picture.show(),
    page: picture.page,
    site: siteOf(picture.page),
    caption,
    ...(author === undefined ? {} : { author }),
    ...(licence === undefined ? {} : { licence }),
    fetched: dayOf(picture.at),
    note: path,
    ...(place.heading === undefined ? {} : { heading: place.heading }),
  };
  if (!(await raceSignal(port.ask(question, ctx.signal), ctx.signal))) {
    return fail('Error: the user did not want this picture in the note, so nothing was written. Do not offer it again unless they ask.');
  }
  // He may have thought about it for minutes, and closed the folder or the site meanwhile.
  const closed = await picture.closed();
  const now = (await refusedPlace(ctx, vault, path)) ?? (closed === null ? null : fail(`Error: nothing was written: ${closed}`));
  if (now !== null) {
    return now;
  }
  return written(ctx, { vault, path }, { picture, question, heading: args['heading'], leftOut: leftOut(question, args) });
}

/** What the model named and the page does not say: it hears so, or it tells him that it stands there. */
function leftOut(question: WebPictureQuestion, args: Record<string, unknown>): string {
  const left = (['author', 'licence'] as const).filter((name) => question[name] === undefined && oneLineOf(args[name], MOST_NAME) !== '');
  return left.length === 0 ? '' : ` Left out, for the page does not say it word for word: ${left.join(' and ')}.`;
}

const refusedPlace = async (ctx: WriteContext, vault: ScopedVault, path: string): Promise<McpToolResult | null> =>
  (await refuseWrite(ctx, vault, path)) ?? (await refuseWrite(ctx, vault, attachmentOf(path)));

/** Whether the folder takes a file. Without an ending: the deny list keeps a model's text out of picture files, and this one is drawn by Drey. */
const attachmentOf = (note: string): string => `${note.slice(0, note.lastIndexOf('/') + 1)}attachments/picture`;

/** The picture beside the note, then the note: he may have typed since he was asked, so its place is looked up again. */
async function written(
  ctx: WriteContext,
  { vault, path }: { readonly vault: ScopedVault; readonly path: string },
  { picture, question, heading, leftOut: left }: { readonly picture: WebPicture; readonly question: WebPictureQuestion; readonly heading: unknown; readonly leftOut: string },
): Promise<McpToolResult> {
  const { saveAsset, dropAsset } = ctx.deps.vault;
  const file = await currentText(ctx.deps, vault.id, path);
  const place = file === null ? `Error: ${path} is gone.` : placeIn(file.text, path, heading);
  if (file === null || typeof place === 'string' || saveAsset === undefined || dropAsset === undefined) {
    return fail(typeof place === 'string' ? place : 'Error: this host keeps no pictures.');
  }
  const stored = await saveAsset.call(ctx.deps.vault, picture.bytes, picture.ext, path, vault.id);
  let done: McpToolResult | string | null = null;
  try {
    done = await commit({ ...ctx, agreed: true }, vault, path, file, withBlock(file.text, place.line, sourceLine(stored, question)), 'overwrite');
  } finally {
    // Where the editor gave no answer the note may name it after all.
    if (typeof done !== 'string' && (await currentText(ctx.deps, vault.id, path).catch(() => null))?.text.includes(stored) !== true) {
      await dropAsset.call(ctx.deps.vault, stored, path, vault.id);
    }
  }
  return typeof done === 'string' ? ok(`The user pressed Insert: the picture and its source are in ${path}${place.heading === undefined ? ', at the end' : `, under "${place.heading}"`}.${left}${done}`) : done;
}
