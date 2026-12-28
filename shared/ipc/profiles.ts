/** IPC contract of *Profiles* in Settings (ADR-0204). The profiles themselves are settings (`profiles` of the app config). */
import type { PluginModelRow } from '../llm';

/** What there is to choose for a profile now; `onLlmCapabilitiesChanged` tells when to ask again. */
export interface ProfileParts {
  /** The plugins that add something to Pia. */
  readonly plugins: readonly { readonly id: string; readonly name: string; readonly description: string }[];
  readonly models: readonly PluginModelRow[];
}

export interface ProfilesIpc {
  profileParts(): Promise<ProfileParts>;
  /** Why the model of a profile, as it is stored, takes no effort; null: it takes one, or it is not there. */
  profileNoEffort(id: string): Promise<string | null>;
}
