/**
 * What a look leaves in the conversation: the words the model reads with the picture, and a last line that names the
 * picture. The picture itself is kept nowhere; the window asks for it by that line and gets it only as long as the file
 * still gives the very same one.
 */
export interface Looked {
  readonly vaultId: string;
  readonly path: string;
  readonly hashes: readonly string[];
  /** Of a PDF: which pages they are, one for each hash. */
  readonly pages?: { readonly from: number; readonly to: number; readonly count: number };
}

const LINE = /^\[picture ([0-9a-f]{32}(?: [0-9a-f]{32})*)(?:, pages (\d+) to (\d+) of (\d+),)? of ([^:\n]*):([^\n]+)\]$/;

export const lookedLine = ({ vaultId, path, hashes, pages }: Looked): string =>
  `[picture ${hashes.join(' ')}${pages === undefined ? '' : `, pages ${pages.from} to ${pages.to} of ${pages.count},`} of ${vaultId}:${path}]`;

/** The pictures a `vault_look` showed, or null. Only for an answer of that tool: any other could quote such a line. */
export function lookedAt(result: string | undefined): Looked | null {
  const found = LINE.exec(result?.split('\n').at(-1) ?? '');
  if (found === null) {
    return null;
  }
  const [, hashes, from, to, count, vaultId, path] = found;
  return { hashes: hashes!.split(' '), vaultId: vaultId!, path: path!, ...(from === undefined ? {} : { pages: { from: Number(from), to: Number(to), count: Number(count) } }) };
}

/** The address of a looked-at picture (`drey-asset:`), the one at `index`: the vault, the picture and its file, of a PDF the page. */
export const lookedUrl = ({ vaultId, path, hashes, pages }: Looked, index: number): string =>
  `drey-asset://${vaultId}/looked/${hashes[index]}/${path.split('/').map(encodeURIComponent).join('/')}${pages === undefined ? '' : `?page=${pages.from + index}`}`;

/** What `vault_look` answers where the model sees no pictures. Prompt text; the window draws a box from it. */
export const blindRefusal = (model: string, path: string): string =>
  `Error: ${model} cannot see pictures, so ${path} was not sent to it. Tell the user that this model cannot see pictures and that another model may.`;

/** The model a {@link blindRefusal} names, or null for any other answer. */
export const blindModel = (result: string): string | null => /^Error: (.+?) cannot see pictures, so /.exec(result)?.[1] ?? null;
