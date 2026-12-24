/** This plugin's own message keys as a type, added to the open list of `shared/i18n`, which names no plugin. */
import type texts from '../strings.en.json';

declare module '../../../shared/i18n/plugin-message-keys' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the plugin's keys, added to the open interface
  interface ExtraMessageKeys extends Record<keyof typeof texts, true> {}
}
