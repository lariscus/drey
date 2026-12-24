/**
 * *Review* wired to the SDK (req-698, D11): the Assistant's own review profiles go into the base's registry
 * (SDK 1.127), the concepts' bars get the button, the pick starts the passes. Nothing of the tickets plugin
 * is imported: a plugin that knows more profiles or the models' tiers registers them with the base.
 */
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { afterWriteReason } from '../../../shared/conversation';
import { createAssistantTurns } from './assistant-turns.js';
import { BUILT_IN_REVIEW_PROFILES } from '../shared/review-handover.js';
import { createReviewBar } from './review-bar.js';
import { openReviewPicker } from './review-picker.js';
import { createReviewRunner, type ReviewRunner } from './review-runner.js';

/** req-813: the document's chats, for *Chat · n* on its bar. */
export interface DocChatsPort {
  count(vaultId: string, path: string): number;
  open(vaultId: string, path: string): void;
  /** Called when the chats or the open documents change; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export function registerReview(api: DreyPluginApi, landed: (chatPath: string) => void, newId: () => string, docChats: DocChatsPort): ReviewRunner {
  api.comments.registerReviewProfiles(() => BUILT_IN_REVIEW_PROFILES);
  // req-878: a pass is a turn of the base on the Assistant's responder, and its Stop the turn's.
  const turns = createAssistantTurns(api);

  let refresh: () => void = () => undefined;
  const runner = createReviewRunner({
    llmEnabled: () => api.llm.enabled(),
    noteDoc: (vaultId, path) => {
      const open = api.documents.list().find((doc) => doc.vaultId === vaultId && doc.path === path);
      return open !== undefined && open.kind === 'text' ? { path: open.path, body: open.buffer, vaultId } : null;
    },
    // No `crew`, no `views`: a review pass starts no build, no crew request and proposes no view.
    ask: (request, taskId) => turns.ask(request, taskId),
    cancel: (taskId) => turns.cancel(taskId),
    afterWriteReason: (failed) => afterWriteReason(failed, (key, params) => api.i18n.t(key, params)),
    question: (profile, path) => api.i18n.t('assistant.review.pass_question', { profile: profile.label, path }),
    landed,
    newId,
    changed: () => refresh(),
  });

  const bar = createReviewBar({
    documents: () => api.documents.list(),
    setItem: (vaultId, path, item) => api.editor.setMetaBarItem(vaultId, path, item),
    llmEnabled: () => api.llm.enabled(),
    state: (vaultId, path) => runner.state(vaultId, path),
    pick: (vaultId, path) => {
      void api.comments.reviewProfiles().then((profiles) =>
        openReviewPicker(api, profiles, (picked) => {
          runner.start(vaultId, path, picked);
        }),
      );
    },
    stop: (vaultId, path) => runner.stop(vaultId, path),
    forget: (vaultId, path) => runner.forget(vaultId, path),
    chatCount: (vaultId, path) => docChats.count(vaultId, path),
    openChat: (vaultId, path) => docChats.open(vaultId, path),
  });
  docChats.subscribe(() => bar.refresh());
  refresh = () => bar.refresh();

  api.documents.onChange((event) => {
    if (event.type === 'docs-changed' || event.type === 'active-changed' || event.type === 'dirty-changed') {
      bar.refresh();
    }
  });
  // The model switched on or off in Settings: the button follows.
  api.llm.onCapabilitiesChanged(() => bar.refresh());
  bar.refresh();
  return runner;
}
