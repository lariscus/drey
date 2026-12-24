/** The texts of the sample, added to `MessageKey` the way a plugin does it. */
declare module '@drey/kernel/i18n/plugin-message-keys' {
  interface ExtraMessageKeys {
    'sample.greeting': true;
  }
}

export const TEXTS = { 'sample.greeting': 'Hello {name}' } as const;
