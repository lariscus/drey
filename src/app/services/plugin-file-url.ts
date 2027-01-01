/** The address of a file of plugin `id`; `path` as the manifest names it, where `#` and `%` are signs like any other. */
export const pluginFileUrl = (id: string, path: string): string => `plugin://${id}/${path.split('/').map(encodeURIComponent).join('/')}`;
