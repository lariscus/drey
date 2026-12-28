import type { MainAppSettings, OwnerChatProfiles, TurnProfileRequest } from '../../../shared/plugin-api';
import type { ChatNoteView } from '../shared/chat-note.js';
import type { AwayAnswering } from './away-chats';
import { keptProfile } from './chat-engine';

export interface AwayProfilesDeps {
  readonly profiles: () => MainAppSettings['allProfiles'];
  /** Who answers the chat's next message, in words. */
  readonly answers: (view: ChatNoteView) => string | undefined;
  /** Rejects with the reason where the profile or its model is not there. */
  readonly check: (as: TurnProfileRequest) => Promise<unknown>;
}

/** The profiles as a page outside Drey picks one (ADR-0215). */
export class AwayProfiles {
  constructor(private readonly deps: AwayProfilesDeps) {}

  ofNewChat(): OwnerChatProfiles | undefined {
    return this.choice(undefined);
  }

  async of(view: ChatNoteView): Promise<AwayAnswering> {
    const kept = keptProfile(view.frontmatter);
    const refused = await this.deps.check(kept).then(() => undefined, (error: unknown) => (error instanceof Error ? error.message : String(error)));
    const profiles = this.choice(kept.profile, refused !== undefined);
    const model = refused === undefined ? this.deps.answers(view) : undefined;
    return { ...(profiles === undefined ? {} : { profiles }), ...(refused === undefined ? {} : { refused }), ...(model === undefined ? {} : { model }) };
  }

  /** `always`: also with one alone, for picking it takes a model back that is not there any more. */
  private choice(kept: string | undefined, always = false): OwnerChatProfiles | undefined {
    const { default: first, all } = this.deps.profiles() ?? { default: '', all: [] };
    return all.length < 2 && !always ? undefined : { options: all.map(({ id, name }) => ({ id, name })), selected: kept ?? first };
  }
}
