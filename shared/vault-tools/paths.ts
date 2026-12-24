// The path forms the vault tools share (moved out of `scope.ts` by D-274).

/**
 * A path argument in the form the vault uses: forward slashes, no
 * leading `./` or `/`, no trailing slash.
 */
export function cleanPath(raw: unknown): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');
}

/** True when `path` is `folder` or lies inside it; an empty folder matches everything. */
export function isUnder(path: string, folder: string): boolean {
  return folder === '' || path === folder || path.startsWith(`${folder}/`);
}
