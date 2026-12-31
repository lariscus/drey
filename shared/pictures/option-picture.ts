/**
 * The picture beside an answer to pick (ADR-0228): a picture file of a vault, or one that was looked at in the chat, by
 * the line the look left (`lookedLine`). The chat's note keeps which one it is, never the picture.
 */
import { lookedAt, lookedUrl } from './looked';
import { isPicturePath } from './types';

export interface OptionPicture {
  readonly vaultId: string;
  readonly path: string;
  /** The very picture that was looked at; absent: the file as it is. */
  readonly hash?: string;
  /** Of a PDF: the page that was looked at. */
  readonly page?: number;
}

/** What a model wrote as a picture. `vault`: the id or the name it put before the path. */
export interface PictureAsked {
  readonly path: string;
  readonly vault?: string;
  readonly looked?: Pick<OptionPicture, 'hash' | 'page'>;
}

/** Null: neither the line of a look nor the path of a picture file. */
export function pictureAsked(text: string): PictureAsked | null {
  const looked = lookedAt(text.trim());
  if (looked !== null) {
    return { path: looked.path, vault: looked.vaultId, looked: { hash: looked.hashes[0]!, ...(looked.pages === undefined ? {} : { page: looked.pages.from }) } };
  }
  const [, vault, path] = /^(?:([^/:]+):)?(.+)$/s.exec(text.trim()) ?? [];
  return path === undefined || !isPicturePath(path) ? null : { path: path.replaceAll('\\', '/'), ...(vault === undefined ? {} : { vault }) };
}

export function optionPictureUrl({ vaultId, path, hash, page }: OptionPicture): string {
  return hash === undefined
    ? `drey-asset://${vaultId}/asset/${path.split('/').map(encodeURIComponent).join('/')}`
    : lookedUrl({ vaultId, path, hashes: [hash], ...(page === undefined ? {} : { pages: { from: page, to: page, count: page } }) }, 0);
}

const isPicture = (raw: unknown): raw is OptionPicture => {
  const { vaultId, path, hash, page } = (raw ?? {}) as Partial<Record<keyof OptionPicture, unknown>>;
  return typeof vaultId === 'string' && /^[\w-]+$/.test(vaultId) && typeof path === 'string' && path !== '' && (hash === undefined || (typeof hash === 'string' && /^[0-9a-f]{32}$/.test(hash))) && (page === undefined || Number.isInteger(page));
};

/** The pictures a question of a note holds, in the order of its answers; one that is mangled is none. */
export function optionPicturesOf(raw: unknown): readonly (OptionPicture | null)[] | undefined {
  return Array.isArray(raw) ? raw.map((one: unknown) => (isPicture(one) ? one : null)) : undefined;
}
