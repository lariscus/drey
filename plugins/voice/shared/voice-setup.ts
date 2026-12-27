/** What the page shows of the two languages and of the user's own files, as the main side tells it. */
import type { ListeningSetup } from './listening';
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
  /** The host does not give the listed file: it is gone there, refused, or lies at a host that is not on the list. */
  | { readonly kind: 'refused'; readonly host: string }
  | { readonly kind: 'wrong'; readonly file: FileKind }
  | { readonly kind: 'space'; readonly drive: string; readonly free: number; readonly needed: number }
  /** Every file is right, but the program does not start. */
  | { readonly kind: 'blocked' }
  /** The installed program is another file now, so it is not started; or it is gone. */
  | { readonly kind: 'exchanged' }
  | { readonly kind: 'missing' };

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
  /** It speaks both languages. */
  readonly both?: true;
}

/** What is known of the graphics card before the voice for both languages is there. Memory in bytes. */
export type CardCheck = { readonly kind: 'fits' | 'none' | 'unknown' } | { readonly kind: 'small'; readonly card: string; readonly memory: number };

/** Why the voice for both languages, though it is there, reads nothing. */
export type BothFault =
  | { readonly kind: 'blocked' | 'exchanged' | 'no_card' }
  /** `factor`: the seconds it needs for one second of speech. */
  | { readonly kind: 'slow'; readonly card: string; readonly factor: number };

export interface BothSetup {
  readonly state: 'none' | 'installed';
  readonly fault: BothFault | null;
  /** Before it is there. */
  readonly check: CardCheck;
  /** The graphics card it runs on, once it was measured. */
  readonly card: string | null;
  /** Bytes on the disk, and about as many to download. */
  readonly takes: number;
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
  readonly listening: ListeningSetup;
  /** The voice for both languages; null while Drey has none to offer. */
  readonly both: BothSetup | null;
  /** null = ready to speak. */
  readonly fault: VoiceFault | null;
}

/** Why an installed language cannot speak; null when it can, or is not installed. */
export function programFaultOf({ state, fault }: LanguageState): VoiceFault | null {
  if (state !== 'installed' || fault === null) {
    return null;
  }
  return fault.kind === 'blocked' ? 'program_blocked' : fault.kind === 'exchanged' ? 'program_changed' : 'program_missing';
}

/** How a change ended, for the window that asked for it. `busy`: another Drey on this computer changes the voices. */
export type InstallEnd = 'installed' | 'ended' | 'busy';
