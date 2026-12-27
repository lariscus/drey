/**
 * `vault_look`: one picture of the vault, shown to a model that can see. The rules are those of `vault_read`; the
 * picture goes out drawn anew and smaller, so neither where nor with what it was taken goes with it.
 */
import { PICTURE_MAX_BYTES, blindRefusal, isPicturePath, lookedLine, type LookSession, type MadePicture, type PictureFault, type PictureMaker } from '../pictures';
import { VAULT_ONE } from './defs';
import { bytesOf, NotOpened, openedOr } from './file-bytes';
import type { ScopedVault, ToolScope } from './scope';
import { fail, ok, refuse, type McpToolDef, type McpToolResult, type ToolVault } from './types';

export const VAULT_LOOK: McpToolDef = {
  name: 'vault_look',
  description:
    'Look at one picture file of the vault (png, jpg, webp, gif): you are shown it, made smaller where it is large. Use it ' +
    'when the answer is in a picture: a photo, a screenshot, a drawing, a chart. You see the picture in this turn only; ' +
    'look again when a later question needs it. What you read off a picture can be wrong, above all numbers and names, so ' +
    'say that you read it off a picture.',
  inputSchema: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'Vault-relative path of the picture, e.g. "attachments/receipt.jpg". Find it with vault_list.' },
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
  'no-picture': 'it is damaged, or no picture',
  'too-hard': 'making a picture of it took too long',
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
  if (!isPicturePath(path)) {
    return fail(`Error: ${path} is no picture (png, jpg, webp, gif). Read it with vault_read.`);
  }
  // Before the file is opened: what a model cannot see is not even read for it.
  const blind = await unseen(port.session, path, signal);
  if (blind !== null) {
    return blind;
  }
  const made = await port.maker.picture(() => bytesOf(port, scope, { vault, path }), signal).catch(openedOr);
  if (made instanceof NotOpened) {
    return made.answer;
  }
  if (made.kind === 'failed') {
    return fail(`Error: ${path} could not be shown: ${FAULTS[made.fault]}.`);
  }
  return shown(vault, path, made.picture);
}
