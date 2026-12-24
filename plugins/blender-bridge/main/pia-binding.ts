/**
 * ADR-0141 for Pia's Blender conversation: once a call let through something of a *Private* folder (a vault tool's
 * `vaultToolsReadPrivate`, her journal's `readPrivate`), the thread is bound to connections allowed to read Private.
 * A turn on a connection without the flag is refused before any model call, and nothing of the thread goes to her
 * memory (`propose`), which connections without the flag read too, and no ticket goes to the crew. A new thread
 * starts unbound, and is bound by its first turn while the running Blender still holds something *Private*.
 */
import { HAND_OVER_BOUND, withForeignSources } from '../../../shared/vault-tools';
import { TOOL } from '../shared/tools';

/** The companion's tool that puts a line on her memory card (the tickets plugin's `propose`). */
const PROPOSE_TOOL = 'propose';

/** The refusal of a memory line in a bound thread — to the model. */
export const PROPOSE_BOUND =
  'Error: nothing is proposed for the memory from this conversation: it read a folder on the Private list, and the memory is read by connections not allowed to read private folders too. Tell the user what you would have proposed instead.';

/** The refusal of a Blender tool on a connection without the flag while the running Blender holds something *Private*. */
export const SCENE_CLOSED =
  'Error: something from a folder on the Private list was put into this Blender, and this connection may not read private folders. Nothing was done. Tell the user: restarting Blender ends this.';

export class ThreadBinding {
  private bound = false;
  private sources: readonly string[] = [];

  /** A call of this thread let through something of a *Private* folder. */
  readonly mark = (): void => {
    this.bound = true;
  };

  /** Whether a call of this thread let *Private* through — its changes outside *Private* are then asked (rule 3). */
  readonly isBound = (): boolean => this.bound;

  /** The sources of text from others this thread read (ADR-0152): its changes of the vault and its code are then asked. */
  readonly foreign = (): readonly string[] => this.sources;

  readonly noteForeign = (sources: readonly string[]): void => {
    this.sources = withForeignSources(this.sources, sources);
  };

  /** Whether a turn on a connection with (`flagged`) or without the flag is refused. */
  refusesTurn(flagged: boolean): boolean {
    return this.bound && !flagged;
  }

  /** The refusal of tool `name` while the thread is bound; null when it may run. */
  toolRefusal(name: string): string | null {
    if (!this.bound) {
      return null;
    }
    // A ticket is the crew's work, and the crew may not read private folders — refused as the Assistant's `build` is.
    return name === PROPOSE_TOOL ? PROPOSE_BOUND : name === TOOL.makeTicket ? HAND_OVER_BOUND : null;
  }
}
