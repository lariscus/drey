/**
 * req-942 (SDK 1.167, ADR-0133): a card a plugin draws (`ConversationCard.render`). The base holds its place in
 * the transcript, the plugin that registered the renderer draws it; where none draws it — the plugin is off, the id is
 * unknown, or the renderer does not draw this target's cards — the card stands as its text, the way the host draws any
 * card. A renderer that throws, or hands back no node, is logged and its card falls back too: a plugin's fault never
 * blanks the thread.
 *
 * Review of req-942: what a renderer drew is let go (`destroy`) when it is drawn anew as another node, leaves the
 * thread, its renderer goes, or the thread is taken down; a card's data that cannot be read as a version (cyclic, a
 * BigInt) stands as its text; and a `rerender` asked while drawing waits for the draw to end.
 *
 * Review of req-943: a redraw runs on every streamed token, so a renderer is looked up once per id and target in a
 * pass (`settle` ends it, a change of the renderers too), and a card is read as its version once per card object.
 */
import type { ConversationCard, ConversationCardContext, ConversationCardDrawn, ConversationCardRenderer, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import type { ConversationPanelApi } from '../panel-api';
import { proposalNode, type CardActions } from './target-card';

/** What the cards act on: the host's card actions, and the target whose cards these are. */
export interface RenderedCardHost extends CardActions {
  activeId(): string;
}

export interface RenderedCards {
  /** The card's transcript entry: the renderer's node, or the card's text when none draws it. */
  entry(key: string, card: ConversationCard): TranscriptEntry;
  /** After the thread was drawn: lets go of the nodes no longer in it, or whose renderer went. */
  settle(): void;
  /** The thread goes: every node drawn is let go. */
  destroy(): void;
}

/** A node on screen and what drew it (null: the card's text). */
interface Held {
  readonly drawn: ConversationCardDrawn;
  readonly renderer: ConversationCardRenderer | null;
  readonly target: string;
}

/** The version keys read so far, by card object: a card the target hands again unchanged is not read again. */
const KEYS = new WeakMap<ConversationCard, string | null>();

/** The card as a version key, or null where it cannot be one. */
function cardKey(card: ConversationCard): string | null {
  const known = KEYS.get(card);
  if (known !== undefined) {
    return known;
  }
  let key: string | null = null;
  try {
    key = JSON.stringify(card);
  } catch (error) {
    console.warn(`card "${card.id}" cannot be read as a version; it stands as its text`, error);
  }
  KEYS.set(card, key);
  return key;
}

function isDrawn(value: unknown): value is ConversationCardDrawn {
  return typeof value === 'object' && value !== null && (value as { node?: unknown }).node instanceof HTMLElement;
}

function letGo(held: Held): void {
  try {
    held.drawn.destroy?.();
  } catch (error) {
    console.warn(`card renderer "${held.renderer?.id ?? 'text'}" failed to let go of its card`, error);
  }
}

export function createRenderedCards(api: Pick<ConversationPanelApi, 'conversations'>, host: RenderedCardHost, rerender: () => void): RenderedCards {
  const held = new Map<string, Held>();
  const seen = new Set<string>();
  /** This pass's lookups, by renderer id and target. */
  const found = new Map<string, ConversationCardRenderer | null>();
  const rendererOf = (id: string, target: string): ConversationCardRenderer | null => {
    const at = `${id}\n${target}`;
    if (!found.has(at)) {
      found.set(at, api.conversations.cardRenderer(id, target));
    }
    return found.get(at) ?? null;
  };
  let queued = false;
  let gone = false;
  /** A redraw asked from inside a draw runs once the draw is done, never re-entering it. */
  const later = (): void => {
    if (queued || gone) {
      return;
    }
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!gone) {
        rerender();
      }
    });
  };
  const context = (card: ConversationCard): ConversationCardContext => ({
    act: (actionId, value) => host.act(card.id, actionId, value),
    busy: () => host.busy(),
    rerender: later,
  });
  /** Puts `drawn` on screen under `key`; what stood there before is let go unless it is the same node. */
  const keep = (key: string, drawn: ConversationCardDrawn, renderer: ConversationCardRenderer | null, target: string): HTMLElement => {
    const before = held.get(key);
    held.set(key, { drawn, renderer, target });
    if (before !== undefined && before.drawn.node !== drawn.node) {
      letGo(before);
    }
    return drawn.node;
  };
  const text = (key: string, card: ConversationCard, target: string, version: string): TranscriptEntry => ({
    kind: 'custom',
    key,
    version: `text|${host.busy() ? 1 : 0}|${version}`,
    render: () => keep(key, { node: proposalNode(host, { ...card, render: undefined }) }, null, target),
  });
  const drawWith = (renderer: ConversationCardRenderer, card: ConversationCard): ConversationCardDrawn | null => {
    try {
      const drawn: unknown = renderer.draw(card, context(card));
      if (isDrawn(drawn)) {
        return drawn;
      }
      console.warn(`card renderer "${renderer.id}" drew no node`);
    } catch (error) {
      console.warn(`card renderer "${renderer.id}" failed to draw its card`, error);
    }
    return null;
  };
  return {
    entry: (key, card) => {
      seen.add(key);
      const target = host.activeId();
      const version = cardKey(card);
      if (version === null) {
        return text(key, { id: card.id, kind: card.kind, text: card.text }, target, `${card.id}|${card.text}`);
      }
      const renderer = card.render === undefined ? null : rendererOf(card.render.renderer, target);
      if (renderer === null) {
        return text(key, card, target, version);
      }
      let own = '';
      try {
        own = renderer.version?.(card) ?? '';
      } catch (error) {
        console.warn(`card renderer "${renderer.id}" failed to version its card`, error);
      }
      return {
        kind: 'custom',
        key,
        version: `${renderer.id}|${host.busy() ? 1 : 0}|${own}|${version}`,
        render: () => {
          const drawn = drawWith(renderer, card) ?? { node: proposalNode(host, { ...card, render: undefined }) };
          return keep(key, drawn, renderer, target);
        },
      };
    },
    settle: () => {
      for (const [key, one] of [...held]) {
        const left = !seen.has(key);
        const rendererGone = one.renderer !== null && rendererOf(one.renderer.id, one.target) !== one.renderer;
        if (left || rendererGone) {
          held.delete(key);
          letGo(one);
        }
      }
      seen.clear();
      found.clear();
    },
    destroy: () => {
      gone = true;
      for (const one of held.values()) {
        letGo(one);
      }
      held.clear();
      seen.clear();
    },
  };
}
