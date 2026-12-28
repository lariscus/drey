import type { ChosenModel, ConversationRef } from '../../../shared/plugin-api/renderer';

type Chat = Pick<ConversationRef, 'id' | 'newChat'>;

export interface ProfileChoice {
  readonly profile: string;
  /** Null: the one of the profile. */
  readonly model: ChosenModel | null;
}

interface Shown extends ProfileChoice {
  readonly web: boolean;
  /** Its name, where it is not the default one. */
  readonly name?: string;
}

const keyOf = ({ id, newChat }: Chat): string => id ?? `new:${newChat ?? ''}`;

/**
 * The profile and the model of each chat, as far as its note does not say them yet, and as its composer showed them last:
 * a message is answered by what he saw when he sent it, whatever another window chose meanwhile.
 */
export class ProfilePicks {
  private readonly picks = new Map<string, Partial<ProfileChoice>>();
  private readonly shownFor = new Map<string, Shown>();
  private readonly listeners = new Set<() => void>();

  pick(chat: Chat, choice: Partial<ProfileChoice>): void {
    this.picks.set(keyOf(chat), { ...this.waiting(chat), ...choice });
  }

  /** What was picked since the chat's last message. */
  waiting(chat: Chat): Partial<ProfileChoice> {
    return this.picks.get(keyOf(chat)) ?? {};
  }

  show(chat: Chat, shown: Shown): void {
    const before = this.shownFor.get(keyOf(chat));
    this.shownFor.set(keyOf(chat), shown);
    if (before?.web !== shown.web) {
      this.listeners.forEach((listener) => listener());
    }
  }

  shown(chat: Chat): Shown | undefined {
    return this.shownFor.get(keyOf(chat));
  }

  /** A message of that chat was answered with it; what was picked meanwhile still waits. */
  carried(chat: Chat, sent: ProfileChoice): void {
    const { profile, model } = this.waiting(chat);
    const left = { ...(profile === undefined || profile === sent.profile ? {} : { profile }), ...(model === undefined || model?.id === sent.model?.id ? {} : { model }) };
    if (Object.keys(left).length === 0) {
      this.picks.delete(keyOf(chat));
    } else {
      this.picks.set(keyOf(chat), left);
    }
  }

  /** Whether the profile of a chat may reach the internet became another. */
  onWeb(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
