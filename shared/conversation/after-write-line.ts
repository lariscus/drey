/**
 * D-314: the line a window shows beside a written answer when steps after the write failed — each step in the
 * catalog's words with its reason. Shared by the base's conversation window and the Assistant's comment answers and
 * review passes, so every surface says it alike.
 */
import type { AfterWriteFailure, AfterWriteStep } from './responder';

const STEP_KEYS = {
  manifest: 'conversation.after_write.manifest',
  'edit-outcome': 'conversation.after_write.edit_outcome',
  'seen-document': 'conversation.after_write.seen_document',
  detail: 'conversation.after_write.detail',
  other: 'conversation.after_write.other',
} as const satisfies Record<AfterWriteStep, string>;

type AfterWriteKey = (typeof STEP_KEYS)[AfterWriteStep] | 'conversation.model.after_write';

type Translate = (key: AfterWriteKey, params?: Record<string, string>) => string;

/** What failed, each step in the catalog's words with its reason when it has one: `a: why; b`. */
export function afterWriteReason(failed: readonly AfterWriteFailure[], t: Translate): string {
  return failed
    .map((one) => {
      const step = t(STEP_KEYS[one.step] ?? STEP_KEYS.other);
      return one.reason === undefined || one.reason === '' ? step : `${step}: ${one.reason}`;
    })
    .join('; ');
}

/** The line, or null when no step failed. */
export function afterWriteLine(failed: readonly AfterWriteFailure[] | undefined, t: Translate): string | null {
  return failed === undefined || failed.length === 0 ? null : t('conversation.model.after_write', { reason: afterWriteReason(failed, t) });
}
