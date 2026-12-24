import type { TerminalProfile, TerminalProfileKind, TerminalProfileSource } from '../../shared/protocol';

/**
 * A profile one source found (req-601c): what it runs, never sent to the
 * renderer. The catalog turns it into a `ResolvedProfile` once it knows
 * which profiles are hidden and which one is the default.
 */
export interface FoundProfile {
  readonly id: string;
  readonly name: string;
  readonly kind: TerminalProfileKind;
  readonly source: TerminalProfileSource;
  readonly file: string;
  readonly args: readonly string[];
  /** Extra variables on top of the scrubbed environment (own profiles). */
  readonly env?: Readonly<Record<string, string>>;
  /** A fixed start folder from the device config (own profiles), used instead of the pane's folder. */
  readonly cwd?: string;
}

/** What a profile runs, with the face the renderer sees. */
export interface ResolvedProfile {
  readonly profile: TerminalProfile;
  readonly file: string;
  readonly args: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly cwd?: string;
}
