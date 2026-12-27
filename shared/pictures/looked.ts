/**
 * What a look leaves in the conversation: the words the model reads with the picture, and a last line that names the
 * picture. The picture itself is kept nowhere; the window asks for it by that line and gets it only as long as the file
 * still gives the very same one.
 */
export interface Looked {
  readonly vaultId: string;
  readonly path: string;
  readonly hashes: readonly string[];
}

const LINE = /^\[picture ((?:[0-9a-f]{32} ?)+)of ([^:\n]*):([^\n]+)\]$/;

export const lookedLine = ({ vaultId, path, hashes }: Looked): string => `[picture ${hashes.join(' ')} of ${vaultId}:${path}]`;

/** The pictures a `vault_look` showed, or null. Only for an answer of that tool: any other could quote such a line. */
export function lookedAt(result: string | undefined): Looked | null {
  const found = LINE.exec(result?.split('\n').at(-1) ?? '');
  return found === null ? null : { hashes: found[1]!.trim().split(' '), vaultId: found[2]!, path: found[3]! };
}

/** The host of a looked-at picture's address (`drey-asset:`): the vault, then what is asked, the picture and its file. */
export const lookedUrl = ({ vaultId, path }: Looked, hash: string): string => `drey-asset://${vaultId}/looked/${hash}/${path.split('/').map(encodeURIComponent).join('/')}`;

/** What `vault_look` answers where the model sees no pictures. Prompt text; the window draws a box from it. */
export const blindRefusal = (model: string, path: string): string =>
  `Error: ${model} cannot see pictures, so ${path} was not sent to it. Tell the user that this model cannot see pictures and that another model may.`;

/** The model a {@link blindRefusal} names, or null for any other answer. */
export const blindModel = (result: string): string | null => /^Error: (.+?) cannot see pictures, so /.exec(result)?.[1] ?? null;
