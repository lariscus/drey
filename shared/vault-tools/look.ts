/**
 * `vault_look`: one picture of the vault, shown to a model that can see. The rules are those of `vault_read`; the
 * picture goes out drawn anew and smaller, so neither where nor with what it was taken goes with it.
 */
import { PICTURE_MAX_BYTES, PICTURES_AT_ONCE, PICTURES_PER_ANSWER, blindRefusal, isPicturePath, lookedLine, type LookSession, type MadePicture, type NoRoom, type PictureFault, type PictureMaker } from '../pictures';
import { VAULT_ONE } from './defs';
import { PAGES_ARGUMENTS, PAGES_WORDS, pagesAsked, pagesShown } from './look-pages';
import { bytesOf, NotOpened, openedOr } from './file-bytes';
import type { ScopedVault, ToolScope } from './scope';
import { fail, ok, refuse, type McpToolDef, type McpToolResult, type ToolVault } from './types';

export const VAULT_LOOK: McpToolDef = {
  name: 'vault_look',
  description:
    `Look at one picture file of the vault (png, jpg, webp, gif)${PAGES_WORDS}. You are shown it, made smaller where it is large. Use it ` +
    'when the answer is in a picture: a photo, a screenshot, a drawing, a chart. You see it in this turn only; ' +
    'look again when a later question needs it. What you read off a picture can be wrong, above all numbers and names, so ' +
    'say that you read it off a picture.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Vault-relative path of the picture or PDF, e.g. "attachments/receipt.jpg". Find it with vault_list.' },
      ...PAGES_ARGUMENTS,
      vault: VAULT_ONE,
    },
    required: ['path'],
  },
};

/** What a look works with, where this host and this call can. */
export interface LookPort {
  readonly maker: PictureMaker;
  readonly session: LookSession;
  bytes(path: string, vaultId: string): Promise<Uint8Array | null>;
}

export function lookPort(deps: { readonly vault: ToolVault; readonly pictures?: PictureMaker }, session: LookSession | undefined): LookPort | null {
  const { vault, pictures } = deps;
  return session === undefined || pictures === undefined || vault.readBytes === undefined ? null : { maker: pictures, session, bytes: (path, vaultId) => vault.readBytes!(path, vaultId, PICTURE_MAX_BYTES) };
}

const FAULTS: Readonly<Record<PictureFault, string>> = {
  'too-large': 'it is too large',
  'no-picture': 'it is damaged, protected with a password, or no picture',
  'too-hard': 'making a picture of it took too much time or memory',
  incomplete: 'a font, a table of characters or a picture on it could not be drawn',
};

const NO_ROOM: Readonly<Record<NoRoom, string>> = {
  round: `this round already shows you ${PICTURES_AT_ONCE} pictures. Look at those first, then ask again.`,
  answer: `this answer has shown you ${PICTURES_PER_ANSWER} pictures, the most one answer may. Answer with what you have seen, name what you have not, and ask the user whether to go on.`,
};

const shown = (vault: ScopedVault, path: string, { attachment, width, height, hash }: MadePicture): McpToolResult => ({
  ...ok(
    `${path} is shown to you after the answers of this round, at ${width} x ${height} pixels, in this turn only. What you read off it can be wrong: say that you read it off a picture.\n${lookedLine({ vaultId: vault.id, path, hashes: [hash] })}`,
  ),
  pictures: [attachment],
});

/** Why the picture is not sent to this model; null: it sees. */
async function unseen(session: LookSession, path: string, signal: AbortSignal | undefined): Promise<McpToolResult | null> {
  const sight = await session.sight(signal);
  switch (sight.kind) {
    case 'sees':
      return null;
    case 'blind':
      return fail(blindRefusal(session.model, path));
    case 'unknown':
      return fail(`Error: it could not be found out whether ${session.model} can see pictures (${sight.reason}), so ${path} was not sent to it.`);
  }
}

export async function vaultLook(port: LookPort, scope: ToolScope, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpToolResult> {
  const located = scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
  const refused = await scope.readRefusal(vault.id, path, false);
  if (refused !== null) {
    return refuse(refused);
  }
  const pages = pagesAsked(path, args);
  if (pages === null && !isPicturePath(path)) {
    return fail(`Error: ${path} is no picture (png, jpg, webp, gif) and no PDF. Read it with vault_read.`);
  }
  // Before the file is opened: what a model cannot see is not even read for it.
  const blind = await unseen(port.session, path, signal);
  if (blind !== null) {
    return blind;
  }
  const { room } = port.session;
  const taken = room.take(pages?.count ?? 1);
  if (typeof taken === 'string') {
    return fail(`Error: ${path} was not shown: ${NO_ROOM[taken]}`);
  }
  let given = 0;
  try {
    const answer = await lookedAtFile(port, scope, { vault, path }, { pages: pages === null ? null : { from: pages.from, count: taken }, signal });
    given = answer.pictures?.length ?? 0;
    return answer;
  } finally {
    room.giveBack(taken - given);
  }
}

/** The file as the model is shown it. */
async function lookedAtFile(
  port: LookPort,
  scope: ToolScope,
  { vault, path }: { readonly vault: ScopedVault; readonly path: string },
  { pages, signal }: { readonly pages: { readonly from: number; readonly count: number } | null; readonly signal: AbortSignal | undefined },
): Promise<McpToolResult> {
  const source = (): Promise<Uint8Array | null> => bytesOf(port, scope, { vault, path });
  const made = await (pages === null ? port.maker.picture(source, signal) : port.maker.pages(source, pages, signal)).catch(openedOr);
  if (made instanceof NotOpened) {
    return made.answer;
  }
  if (made.kind === 'failed') {
    return fail(`Error: ${path}${pages === null || made.fault === 'no-picture' ? '' : `, page ${pages.from},`} could not be shown: ${FAULTS[made.fault]}.`);
  }
  if (pages === null || !('pictures' in made)) {
    return 'picture' in made ? shown(vault, path, made.picture) : fail(`Error: ${path} could not be shown.`);
  }
  return made.pictures.length === 0 ? fail(`Error: ${path} has only ${made.count === 1 ? '1 page' : `${made.count} pages`}, so start_page ${pages.from} is past its end.`) : pagesShown({ vaultId: vault.id, path }, pages.from, { ...made, stopped: made.stopped === undefined ? null : FAULTS[made.stopped] });
}
