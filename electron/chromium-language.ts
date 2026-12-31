/**
 * Chromium's own strings (the PDF viewer's toolbar, error pages, a message
 * box's default button) are drawn in Chromium's UI language, which follows
 * the OS. Drey's UI is English (AGENTS.md, Language Convention), so every
 * process entry that creates windows pins it to en-GB before `ready` (D-126;
 * en-GB, not en-US, keeps 24-hour time fields). Web pages still come in the
 * user's language: the browser plugin sets its session's `Accept-Language`
 * from the system's languages (`plugins/browser/main/accept-languages.ts`).
 *
 * The pin also names the language of Chromium's own spell checker, and Chromium
 * fetches its dictionary from Google for every session, `spellcheck: false` or
 * not. Drey checks spelling itself (`spellcheck.ts`), so each session gets no
 * language the moment it is made.
 */

export const CHROMIUM_UI_LANGUAGE = 'en-GB';

/** The slice of Electron's `app` this needs; the entries pass the real one. */
export interface CommandLineHost {
  readonly commandLine: { appendSwitch(name: string, value?: string): void };
  on(event: 'session-created', listener: (session: { setSpellCheckerLanguages(languages: string[]): void }) => void): unknown;
}

/** Must run before `ready`. */
export function pinChromiumLanguage(app: CommandLineHost): void {
  app.commandLine.appendSwitch('lang', CHROMIUM_UI_LANGUAGE);
  app.on('session-created', (session) => session.setSpellCheckerLanguages([]));
}
