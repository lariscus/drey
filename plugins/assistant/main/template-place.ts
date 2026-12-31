/** Where a template lies that an older chat names: the template tools it was read or written with took names, not paths. */

/** The folder of `dir`, forward slashes, no edges; `other` when there is none. */
const folder = (dir: string | undefined, other: string): string => (dir ?? '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || other;

/** `name` as a place to judge; null: no template can have been there. */
export function templateAt(folders: { readonly dir?: string; readonly promptsDir?: string } | undefined, name: string): string | null {
  const plain = name.trim().replace(/\\/g, '/');
  const segments = plain.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (/^[a-zA-Z]:/.test(plain) || segments.length === 0 || segments.includes('..')) {
    return null;
  }
  const dir = folder(folders?.dir, 'templates');
  const path = `${dir}/${segments.join('/')}`;
  const file = path.toLowerCase().endsWith('.md') ? path : `${path}.md`;
  return file.toLowerCase().startsWith(`${folder(folders?.promptsDir, `${dir}/prompts`).toLowerCase()}/`) ? null : file;
}
