/**
 * A panel opened as a tab (req-853) is a document of the base kind `panel` whose key names the panel:
 * `panel://<widget id>`. `://` keeps the key away from vault paths, as for every registered kind.
 */
export const PANEL_DOC_KIND = 'panel';

const PREFIX = 'panel://';

/** The tab key of panel `id`. */
export function panelTabKey(id: string): string {
  return PREFIX + id;
}

/** The panel a tab key names, or null when the key is not a panel's. */
export function panelIdOfKey(key: string | null | undefined): string | null {
  return key !== null && key !== undefined && key.startsWith(PREFIX) && key.length > PREFIX.length
    ? key.slice(PREFIX.length)
    : null;
}
