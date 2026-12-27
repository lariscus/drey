/**
 * The skills on the Assistant's next message (ADR-0181), each a chip above the input. One he picked with `/` goes with
 * one message; a draft he tries stands in the chat that was opened for it, for as long as the chat is.
 */
import type { ConversationRef } from '../../../shared/plugin-api/renderer';
import { SKILLS_MAX, type AskSkill } from '../shared/ask.js';

export interface SkillChip extends AskSkill {
  readonly name: string;
}

type Chat = Pick<ConversationRef, 'id' | 'newChat'>;

const sameSkill = (a: AskSkill, b: AskSkill): boolean => a.vaultId === b.vaultId && a.path === b.path;
const sameChat = (a: Chat, b: Chat): boolean => (a.id === null ? b.id === null && a.newChat === b.newChat : a.id === b.id);

export class SkillChips {
  private picked: readonly SkillChip[] = [];
  private tries: readonly { readonly chat: Chat; readonly chip: SkillChip }[] = [];

  constructor(
    private readonly chat: () => Chat,
    private readonly changed: () => void,
  ) {}

  /** What the next message of the chat on screen carries. */
  all(): readonly SkillChip[] {
    return [...this.tried(), ...this.picked];
  }

  /** False: the message carries as many as an answer takes. */
  pick(chip: SkillChip): boolean {
    if (this.all().some((one) => sameSkill(one, chip))) {
      return true;
    }
    if (this.all().length >= SKILLS_MAX) {
      return false;
    }
    this.picked = [...this.picked, chip];
    this.changed();
    return true;
  }

  /** Puts a draft on every message of the chat on screen. */
  tryHere(chip: SkillChip): void {
    this.tries = [...this.tries, { chat: this.chat(), chip }];
    this.changed();
  }

  drop(chip: SkillChip): void {
    this.picked = this.picked.filter((one) => one !== chip);
    this.tries = this.tries.filter((one) => one.chip !== chip);
    this.changed();
  }

  /** The message goes out with its chips; those it alone had are given back so that a message that fails keeps them. */
  send(): readonly SkillChip[] {
    const gone = this.picked;
    this.picked = [];
    return gone;
  }

  giveBack(chips: readonly SkillChip[]): void {
    chips.forEach((chip) => this.pick(chip));
  }

  /** The new chat `from` got its note. */
  landed(from: Chat, id: string): void {
    this.tries = this.tries.map((one) => (sameChat(one.chat, from) ? { ...one, chat: { id } } : one));
  }

  /** The drafts tried in the chat on screen. */
  tried(): readonly SkillChip[] {
    const here = this.chat();
    return this.tries.flatMap(({ chat, chip }) => (sameChat(chat, here) ? [chip] : []));
  }
}

export const askSkillsOf = (chips: readonly SkillChip[]): AskSkill[] => chips.map(({ vaultId, path, draft }) => ({ vaultId, path, ...(draft === true ? { draft } : {}) }));
