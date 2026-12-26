/** What the page shows of the two languages and of the user's own files, as the main side tells it. */
import type { SpokenLanguage } from './spoken-words';
import type { VoiceFault } from './voice';

export const LANGUAGES: readonly SpokenLanguage[] = ['de', 'en'];
export const isLanguage = (value: unknown): value is SpokenLanguage => LANGUAGES.some((language) => language === value);

/** Which answers the user's own files read. */
export type OwnUse = 'none' | SpokenLanguage | 'all';
export const OWN_USES: readonly OwnUse[] = ['none', ...LANGUAGES, 'all'];
export const readsOwn = (use: OwnUse, language: SpokenLanguage): boolean => use === 'all' || use === language;

/** What a listed file is; the page names it when it is not the one Drey expects. */
export type FileKind = 'program' | 'model' | 'voice';

/** Why an installation did not end; what is loaded stays, except a wrong file. */
export type InstallFault =
  | { readonly kind: 'unreachable'; readonly host: string }
  | { readonly kind: 'wrong'; readonly file: FileKind }
  | { readonly kind: 'space'; readonly drive: string; readonly free: number; readonly needed: number }
  /** Every file is right, but the program does not start. */
  | { readonly kind: 'blocked' };

export interface LanguageState {
  readonly state: 'none' | 'loading' | 'stopped' | 'installed';
  readonly fault: InstallFault | null;
  /** Bytes: here already, to load in all, and of these for the program. */
  readonly have: number;
  readonly total: number;
  readonly program: number;
  readonly voices: number;
}

export interface VoiceChoice {
  readonly id: string;
  readonly label: string;
}

export interface LanguageSetup extends LanguageState {
  /** The voices of what reads this language, and the one that speaks; none while nothing of its own reads it. */
  readonly choices: readonly VoiceChoice[];
  readonly voice: string | null;
}

/** What the two sides tell each other about what is there to speak with. */
export interface VoiceSetup {
  /** Whether Drey can install a language on this system. */
  readonly installable: boolean;
  readonly languages: Readonly<Record<SpokenLanguage, LanguageSetup>>;
  /** The user's own program and model folder, what they read, and what is wrong with them. */
  readonly program: string | null;
  readonly model: string | null;
  readonly own: OwnUse;
  readonly ownFault: VoiceFault | null;
  /** What an installed language takes on the disk, bytes. */
  readonly takes: Readonly<Record<SpokenLanguage | 'program', number>>;
  /** One of `SPEEDS`. */
  readonly speed: number;
  /** null = ready to speak. */
  readonly fault: VoiceFault | null;
}

/** How an installation ended, for the window that asked for it. */
export type InstallEnd = 'installed' | 'ended';
