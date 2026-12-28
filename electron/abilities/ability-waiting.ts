/** Tells each ability in which chats of its things something waits for the owner (ADR-0204): the whole list, when it is another one. */
import type { AbilityChats } from '../../shared/plugin-api';
import type { RegisteredAbility } from './ability-registry';

export class AbilityWaiting {
  private chats: AbilityChats | null = null;
  private readonly told = new WeakMap<RegisteredAbility, string>();
  private running: Promise<void> | null = null;
  private again = false;

  constructor(
    private readonly owners: () => readonly RegisteredAbility[],
    private readonly log: (message: string) => void,
  ) {}

  held(): AbilityChats | null {
    return this.chats;
  }

  /** The returned function lets go of them: then nothing waits any more. */
  hold(chats: AbilityChats): () => void {
    this.chats = chats;
    const quiet = chats.onWaiting(this.look);
    this.look();
    return () => {
      quiet();
      if (this.chats === chats) {
        this.chats = null;
        this.look();
      }
    };
  }

  /** Resolves once every ability knows. */
  async idle(): Promise<void> {
    while (this.running !== null) {
      await this.running;
    }
  }

  readonly look = (): void => {
    this.again = true;
    this.running ??= this.run();
  };

  private async run(): Promise<void> {
    await Promise.resolve(); // `running` is set by now
    while (this.again) {
      this.again = false;
      for (const owner of this.owners().filter(({ ability }) => ability.things?.waiting !== undefined)) {
        await this.tell(owner).catch((error: unknown) => this.log(`what waits in the chats of "${owner.ability.id}" was not told: ${error instanceof Error ? error.message : String(error)}`));
      }
    }
    this.running = null; // at once with the last look at `again`, or a look in between would be lost
  }

  private async tell(owner: RegisteredAbility): Promise<void> {
    if (this.chats === null && !this.told.has(owner)) {
      return; // the plugin that keeps the chats is not there, or not yet
    }
    const ids = [...new Set((await this.chats?.waiting(owner.ability.id)) ?? [])].sort();
    const list = JSON.stringify(ids);
    if (this.told.get(owner) !== list && !owner.gone.aborted) {
      owner.ability.things!.waiting!(ids);
      this.told.set(owner, list);
    }
  }
}
