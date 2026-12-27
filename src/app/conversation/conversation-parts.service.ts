import { Injectable } from '@angular/core';
import type { MicrophoneAccess } from '../../../shared/ipc-api';
import type { ComposerPartsProvider, ConversationComposer, ConversationStrip, ConversationStripPlace, ConversationTarget, DictationSource, Unsubscribe } from '../../../shared/plugin-api/renderer';

/**
 * What a plugin adds around conversations the base host draws (SDK 1.174, req-945 B2, ADR-0133): a strip above
 * whichever one is on screen (the Assistant's door to the open document's chats), and composer parts for a
 * conversation that keeps none itself and takes a guest's (`ConversationTarget.guestParts` — who consents is the side
 * that owns the conversation, as for a chip). Plugins only register; what is registered is read by the base host alone
 * (`ConversationHostParts`), never over the SDK: through it a plugin could attach to another's chat unasked.
 */
@Injectable({ providedIn: 'root' })
export class ConversationPartsService {
  private stripList: readonly { readonly strip: ConversationStrip; readonly place: ConversationStripPlace }[] = [];
  private providers: readonly ComposerPartsProvider[] = [];
  private dictationSource: DictationSource | null = null;
  private readonly listeners = new Set<() => void>();

  registerStrip(strip: ConversationStrip, place: ConversationStripPlace = 'thread'): Unsubscribe {
    const entry = { strip, place };
    this.stripList = [...this.stripList, entry];
    this.changed();
    return () => {
      this.stripList = this.stripList.filter((one) => one !== entry);
      this.changed();
    };
  }

  strips(place: ConversationStripPlace = 'thread'): readonly ConversationStrip[] {
    return this.stripList.filter((entry) => entry.place === place).map((entry) => entry.strip);
  }

  /** One plugin listens at a time; the first keeps the microphone. */
  registerDictation(source: DictationSource): Unsubscribe {
    if (this.dictationSource !== null) {
      console.warn('a second plugin wants the microphone of the message field and does not get it');
      return () => undefined;
    }
    this.dictationSource = source;
    const off = source.onChange(() => this.changed());
    this.changed();
    return () => {
      if (this.dictationSource === source) {
        off();
        this.dictationSource = null;
        this.changed();
      }
    };
  }

  dictation(): DictationSource | null {
    return this.dictationSource;
  }

  registerParts(provider: ComposerPartsProvider): Unsubscribe {
    this.providers = [...this.providers, provider];
    this.changed();
    return () => {
      this.providers = this.providers.filter((one) => one !== provider);
      this.changed();
    };
  }

  /** A conversation's own parts, else the first a guest offers one that takes them; a provider that throws offers none. */
  partsOf(target: ConversationTarget): ConversationComposer | null {
    if (target.composer !== undefined) {
      return target.composer;
    }
    if (target.guestParts !== true) {
      return null;
    }
    for (const provider of this.providers) {
      try {
        const parts = provider(target);
        if (parts !== null) {
          return parts;
        }
      } catch (error) {
        console.warn('a composer parts provider failed:', error);
      }
    }
    return null;
  }

  onChange(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** What the base host reads beside the plugin API: the strips, the recognition and composer parts, and the targets themselves. */
export type ConversationHostParts = Pick<ConversationPartsService, 'strips' | 'dictation' | 'partsOf' | 'onChange'> & {
  targets(): readonly ConversationTarget[];
  /** Lets this window open the microphone, or no longer; only while somebody dictates. */
  microphone(open: boolean): Promise<MicrophoneAccess>;
  /** Whether a dialog holds the keyboard of this window. */
  readonly dialog: { open(): boolean; onChange(listener: () => void): Unsubscribe };
};
