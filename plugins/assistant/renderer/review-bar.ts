/**
 * *Review* on a concept's bar (req-698, D11): every open note with `kind: concept` gets the Assistant's line in
 * the editor's meta bar (SDK 1.69 `editor.setMetaBarItem`) — one icon button, *Review*, at the bar's right end.
 * While its passes run the line says which one and the button stops them; a pass that failed says so until
 * the next review. Works without the tickets plugin: the concept mark is the note's own frontmatter
 * (`shared/markdown/note-kind.ts`, req-700), read from the tab as it is now.
 *
 * req-813: every open document that has chats of its own also gets *Chat · n* (SDK 1.139 `extraButtons`) —
 * one click opens its latest chat; a concept shows it beside *Review*.
 *
 * Pure of the SDK: the documents, the bar and the runner come in as ports.
 */
import type { MetaBarItem } from '../../../shared/plugin-api/renderer';
import { isConceptNote } from '../../../shared/markdown/note-kind';
import type { ReviewState } from './review-runner.js';

/** An open document as the bar needs it. */
export interface ReviewBarDoc {
  readonly vaultId: string | null;
  readonly path: string;
  readonly kind: string;
  readonly buffer: string;
}

export interface ReviewBarPorts {
  documents(): readonly ReviewBarDoc[];
  setItem(vaultId: string, path: string, item: MetaBarItem | null): void;
  llmEnabled(): boolean;
  state(vaultId: string, path: string): ReviewState | null;
  /** *Review*: opens the pick for this note. */
  pick(vaultId: string, path: string): void;
  /** *Stop review*. */
  stop(vaultId: string, path: string): void;
  /** The note is no longer open or no longer a concept: forget a failure shown for it. */
  forget(vaultId: string, path: string): void;
  /** req-813: how many chats are bound to this document. */
  chatCount(vaultId: string, path: string): number;
  /** req-813: *Chat · n* — opens the document's latest chat. */
  openChat(vaultId: string, path: string): void;
}

export const REVIEW_ICON = 'messages-square';
export const STOP_ICON = 'square';

/** The line for one concept: idle, running, failed, or written with a later step failed. */
export function reviewItemOf(state: ReviewState | null, llmOn: boolean, run: { pick(): void; stop(): void }): MetaBarItem {
  if (state?.kind === 'running') {
    return {
      labelKey: 'assistant.review.running',
      params: { profile: state.profile, index: state.index + 1, count: state.count },
      tone: 'busy',
      button: { labelKey: 'assistant.review.stop', icon: STOP_ICON, run: () => run.stop() },
    };
  }
  const button: MetaBarItem['button'] = {
    labelKey: 'assistant.review',
    icon: REVIEW_ICON,
    ...(llmOn ? {} : { disabledKey: 'assistant.review.off' }),
    run: () => run.pick(),
  };
  if (state?.kind === 'failed') {
    return { labelKey: 'assistant.review.failed', params: { profile: state.profile }, tone: 'problem', button };
  }
  if (state?.kind === 'written') {
    return { labelKey: 'assistant.review.after_write', params: { profile: state.profile, reason: state.message }, tone: 'problem', button };
  }
  return { labelKey: '', button };
}

export interface ReviewBar {
  /** Reads the open documents again and sets each concept's line. */
  refresh(): void;
}

const keyOf = (vaultId: string, path: string): string => `${vaultId}\u0000${path}`;

export function createReviewBar(ports: ReviewBarPorts): ReviewBar {
  /** The lines handed to the host, by note, as a signature to skip a round that changes nothing. */
  const shown = new Map<string, { vaultId: string; path: string; sig: string }>();

  return {
    refresh: () => {
      const llmOn = ports.llmEnabled();
      const seen = new Set<string>();
      for (const doc of ports.documents()) {
        if (doc.vaultId === null || doc.kind !== 'text') {
          continue;
        }
        const { vaultId, path } = doc;
        const concept = isConceptNote(doc.buffer);
        const chats = ports.chatCount(vaultId, path);
        if (!concept && chats === 0) {
          continue;
        }
        const key = keyOf(vaultId, path);
        seen.add(key);
        const state = concept ? ports.state(vaultId, path) : null;
        const sig = JSON.stringify([concept, state, llmOn, chats]);
        if (shown.get(key)?.sig === sig) {
          continue;
        }
        shown.set(key, { vaultId, path, sig });
        const base: MetaBarItem = concept
          ? reviewItemOf(state, llmOn, { pick: () => ports.pick(vaultId, path), stop: () => ports.stop(vaultId, path) })
          : { labelKey: '' };
        ports.setItem(
          vaultId,
          path,
          chats === 0
            ? base
            : { ...base, params: { ...base.params, count: chats }, extraButtons: [{ labelKey: 'assistant.bar.chat', run: () => ports.openChat(vaultId, path) }] },
        );
      }
      for (const [key, entry] of [...shown]) {
        if (!seen.has(key)) {
          shown.delete(key);
          ports.forget(entry.vaultId, entry.path);
          ports.setItem(entry.vaultId, entry.path, null);
        }
      }
    },
  };
}
