/**
 * The message keys of the plugins as a type. This module names no plugin: each one adds the keys of its own catalog
 * by module augmentation (`plugins/<id>/shared/message-keys.d.ts`), and so does the crew catalog. A program that
 * compiles plugin code includes those files. The programs of the core do not, so a core file that reads a plugin's
 * key does not compile.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- filled by augmentation only
export interface ExtraMessageKeys {}

/** A key some plugin of this program brings. */
export type PluginMessageKey = keyof ExtraMessageKeys;
