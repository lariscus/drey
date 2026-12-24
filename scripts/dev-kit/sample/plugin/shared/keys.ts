import type texts from '../strings.en.json';

/** Makes the plugin's own texts known to `api.i18n.t`. */
declare module '@drey/kernel/i18n/plugin-message-keys' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the keys are the content
  interface ExtraMessageKeys extends Record<keyof typeof texts, true> {}
}
