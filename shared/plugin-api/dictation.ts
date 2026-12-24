/** The answer of one start of the system's voice typing; the call never rejects. `error` is for the log, not for the screen. */
export type DictationOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string };
