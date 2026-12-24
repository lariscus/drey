import { Injectable, inject } from '@angular/core';
import type { DreyPluginApi, Unsubscribe } from '../../../shared/plugin-api/renderer';
import {
  CardRenderersService,
  ComposerChipsService,
  ComposerRegistryService,
  ConversationContextService,
  ConversationTurnsService,
  type ConversationPanelApi,
  type PanelConversations,
} from '../conversation';
import { ConversationTargetsService } from './conversation-targets.service';
import { HandOverService } from './hand-over.service';

/** Adds to the plugin interface what only the base's conversation panel calls (`ConversationPanelApi`). */
@Injectable({ providedIn: 'root' })
export class PanelWiringService {
  private readonly targets = inject(ConversationTargetsService);
  private readonly turns = inject(ConversationTurnsService);
  private readonly context = inject(ConversationContextService);
  private readonly composer = inject(ComposerRegistryService);
  private readonly renderers = inject(CardRenderersService);
  private readonly chips = inject(ComposerChipsService);
  private readonly handOver = inject(HandOverService);

  /** The panel's interface over `api`; `dispose` ends every subscription it still holds. */
  open(api: DreyPluginApi): { readonly api: ConversationPanelApi; dispose(): void } {
    const held = new Set<Unsubscribe>();
    const track = (off: Unsubscribe): Unsubscribe => {
      const one = (): void => {
        if (held.delete(one)) {
          off();
        }
      };
      held.add(one);
      return one;
    };
    return {
      api: {
        ...api,
        conversations: { ...api.conversations, ...this.conversations(track) },
        editor: { ...api.editor, openHandOver: (ref) => this.handOver.open(ref), handOverCard: (ref, note) => this.handOver.card(ref, note) },
      },
      dispose: () => {
        for (const off of [...held]) {
          off();
        }
      },
    };
  }

  private conversations(track: (off: Unsubscribe) => Unsubscribe): PanelConversations {
    return {
      targets: () => this.targets.targets(),
      onTargetsChange: (listener) => track(this.targets.onTargetsChange(listener)),
      onSelect: (listener) => track(this.targets.onSelect(listener)),
      models: (responderId, conversation, options) => this.turns.models(responderId, conversation, options ?? {}, this.targets.targets()),
      choose: (responderId, conversation, choice) => this.turns.choose(responderId, conversation, choice, this.targets.targets()),
      gatherContext: (draft) => this.context.gather(draft),
      cardRenderer: (id, targetId) => this.renderers.get(id, targetId, this.targets.ownerOf(targetId)),
      onCardRenderers: (listener) => track(this.renderers.onChange(listener)),
      slash: (query, context, onLate) => this.composer.slash(query, context, onLate),
      composerChips: (context) => this.chips.chipsFor(context),
      onComposerChips: (listener) => track(this.chips.onChange(listener)),
      mentions: (query, context) => this.chips.mentions(query, context),
    };
  }
}
