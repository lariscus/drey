/**
 * The plain lines of a target's thread (SDK 1.64; req-452): a run of them between two replies folds into one quiet line.
 */
import type { ConversationMessage, TranscriptEntry, DreyPluginApi } from '../../../../shared/plugin-api/renderer';
import { engineStep, type EngineStep } from './engine-step';

/**
 * A run of plain lines as one fold: its label the one event's own words, or how many there were; opened, a quiet step
 * row each: icon, verb, target, meta.
 */
export function linesFold(api: DreyPluginApi, lines: readonly ConversationMessage[]): TranscriptEntry {
  const first = lines[0]!;
  const steps = lines.map((message) => ({ message, step: engineStep(message.text) }));
  const only = steps.length === 1 ? steps[0]!.step : null;
  const label = only === null ? api.i18n.t('conversation.target.events', { count: steps.length }) : only.target === undefined ? first.text : `${only.name} ${only.target}`;
  return {
    kind: 'fold',
    key: `lines:${first.id}`,
    label,
    ...(first.line !== undefined ? { time: first.line.time } : {}),
    ...(first.at !== undefined ? { at: first.at } : {}),
    entries: steps.map(({ message, step }) => lineRow(message, step)),
  };
}

/** One line of the fold as a quiet step row with its own time: the fold's head carries only the first. */
function lineRow(message: ConversationMessage, step: EngineStep): TranscriptEntry {
  const time = message.line?.time ?? '';
  return {
    kind: 'tool',
    key: `m:${message.id}`,
    tool: {
      name: step.name,
      state: 'done',
      icon: step.icon,
      ...(time !== '' ? { time } : {}),
      ...(step.target !== undefined ? { target: step.target } : {}),
      ...(step.meta !== undefined ? { result: step.meta } : {}),
    },
  };
}
