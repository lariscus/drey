/**
 * Source paths as the definition writes them (ADR-0116): absolute, or
 * relative to the main folder. Pure string work, both slash directions,
 * so the core, the crew and a phone-side reader resolve them alike.
 */

/** An absolute path: a drive letter, a UNC share or a POSIX root. */
export function isAbsoluteSourcePath(value: string): boolean {
  return /^([a-zA-Z]:[\\/]|[\\/]{2}|\/)/.test(value.trim());
}

/**
 * The absolute folder a source path names: as written when absolute, else
 * joined to the main folder with `.` and `..` collapsed. Forward slashes,
 * no trailing slash (a drive root keeps its `X:/`).
 */
export function resolveSourcePath(mainFolder: string, value: string): string {
  const written = value.trim().replace(/\\/g, '/');
  const base = mainFolder.trim().replace(/\\/g, '/');
  const joined = isAbsoluteSourcePath(written) ? written : `${base.replace(/\/+$/, '')}/${written}`;
  const result = collapseSegments(joined.split('/')).join('/');
  const withRoot = isDriveRoot(result) ? `${result}/` : result;
  return joined.startsWith('//') ? `/${withRoot}` : withRoot || '/';
}

function isDriveRoot(segment: string): boolean {
  return /^[a-zA-Z]:$/.test(segment);
}

/** `.` and empty segments dropped (the leading root kept), `..` taking one back but never the root. */
function collapseSegments(parts: readonly string[]): string[] {
  const out: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      const atRoot = out.length === 1 && (out[0] === '' || isDriveRoot(out[0]));
      if (out.length > 0 && !atRoot) {
        out.pop();
      }
    } else if (part !== '.' && (part !== '' || out.length === 0)) {
      out.push(part);
    }
  }
  return out;
}

/**
 * How a folder is best written in the definition: relative to the main
 * folder when it lies under the main folder's parent tree on the same root,
 * else absolute. Keeps a definition portable when main folder and
 * repositories sit side by side on every device.
 */
export function writeSourcePath(mainFolder: string, folder: string): string {
  const main = resolveSourcePath(mainFolder, '.');
  const target = resolveSourcePath(mainFolder, folder);
  const a = main.split('/');
  const b = target.split('/');
  if (a[0]?.toLowerCase() !== b[0]?.toLowerCase()) {
    return target;
  }
  let common = 0;
  while (common < a.length && common < b.length && a[common].toLowerCase() === b[common].toLowerCase()) {
    common++;
  }
  const ups = a.length - common;
  if (ups > 2) {
    return target;
  }
  const rest = b.slice(common);
  const relative = [...Array<string>(ups).fill('..'), ...rest].join('/');
  return relative === '' ? '.' : relative;
}
