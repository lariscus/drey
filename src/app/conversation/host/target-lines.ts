/**
 * The engine's plain lines of a target's thread (SDK 1.64; req-452, D-153, D-173, req-693; split from `target-view.ts` in
 * the review of req-942): a run of them between two replies folds into one quiet line, a session's tool calls each a
 * step row, a line that opens something a row the reader clicks.
 */
import type { ConversationMessage, DreyPluginApi, TranscriptEntry } from '../../../../shared/plugin-api/renderer';
import { engineStep, type EngineStep } from './engine-step';
import { knownStepIcon, stepVerb } from './tool-steps';
import type { TargetController } from './targets';

/** D-153: the longest line about no ticket that stands as one row instead of a fold (characters). */
const ROW_TEXT_MAX = 64;

/**
 * A run of plain lines (SDK 1.64, engine events) as one fold (req-452): its label the one event's own
 * words, or how many there were; opened, a quiet step row each — icon, verb, ticket, meta. Since req-693 a run
 * of a session's tool calls (SDK 1.123, `line.tool`) folds the same way, labelled by how many calls it holds,
 * and one call stands as its own row.
 */
export function linesFold(api: DreyPluginApi, targets: TargetController, lines: readonly ConversationMessage[]): TranscriptEntry {
  const first = lines[0]!;
  const one = engineStep(first.text);
  const stamp = { ...(first.line !== undefined ? { time: first.line.time } : {}), ...(first.at !== undefined ? { at: first.at } : {}) };
  if (first.line?.setup === true) {
    // D-173 (SDK 1.128): a session's set-up — where it runs, slot, pool, route — is no tool call: its own quiet fold.
    return {
      kind: 'fold',
      key: `lines:${first.id}`,
      label: api.i18n.t('conversation.target.setup'),
      ...stamp,
      entries: lines.map((message) => ({ kind: 'notice', key: `m:${message.id}`, tone: 'quiet', text: message.text })),
    };
  }
  if (first.line?.tool !== undefined) {
    // req-693: the log of a ticket's session in short lines — one call is one quiet tool row.
    if (lines.length === 1) {
      return lineRow(api, targets, first, one);
    }
    // D-173: folded, the head still says what the session does now — its newest call after the count.
    const last = lines[lines.length - 1]!.line!.tool!;
    return {
      kind: 'fold',
      key: `lines:${first.id}`,
      label: api.i18n.t('transcript.tool_calls', { count: lines.length }),
      steps: true,
      hint: last.target === undefined ? stepVerb(api.i18n.t, last.name, last.state) : `${stepVerb(api.i18n.t, last.name, last.state)} ${last.target}`,
      ...stamp,
      entries: lines.map((message) => lineRow(api, targets, message, engineStep(message.text))),
    };
  }
  if (lines.length === 1 && first.line?.open !== undefined && (one.target !== undefined || first.text.length <= ROW_TEXT_MAX)) {
    // D-153: one line that opens something is that row itself — a fold around it would ask for a second click. A long
    // sentence naming no ticket keeps its fold: the head wraps, a row would cut it.
    const row = lineRow(api, targets, first, one);
    return row.kind === 'tool' && first.at !== undefined ? { ...row, tool: { ...row.tool, at: first.at } } : row;
  }
  const steps = lines.map((message) => ({ message, step: engineStep(message.text) }));
  const only = steps.length === 1 ? steps[0]!.step : null;
  // A line that names no ticket is no crew step (Pia's *Shaping done · one ticket · Plan started*, req-584): its words stay whole.
  const label =
    only === null ? api.i18n.t('conversation.target.events', { count: steps.length }) : only.target === undefined ? lines[0]!.text : `${only.name} ${only.target}`;
  return {
    kind: 'fold',
    key: `lines:${lines[0]!.id}`,
    label,
    ...(lines[0]!.line !== undefined ? { time: lines[0]!.line.time } : {}),
    ...(lines[0]!.at !== undefined ? { at: lines[0]!.at } : {}),
    entries: steps.map(({ message, step }) => lineRow(api, targets, message, step)),
  };
}

/**
 * One line of the fold as a quiet step row (req-452) with its own time (D-153: the fold's head carries only the first);
 * a line that opens something (SDK 1.108) is a row the reader clicks, its open going to the target as `act(id, 'open')` — also while the target works.
 */
function lineRow(api: DreyPluginApi, targets: TargetController, message: ConversationMessage, step: EngineStep): TranscriptEntry {
  const time = message.line?.time ?? '';
  const open = message.line?.open;
  // req-693 (SDK 1.123): a tool call of a session the target streams is the transcript's own tool row, as the target hands it.
  if (message.line?.tool !== undefined) {
    // req-848: her call is one of the turn's steps, named as the Assistant names its own (*Read concepts/chestnut.md*).
    const tool = message.line.tool;
    const icon = tool.state === 'locked' ? undefined : (tool.icon ?? knownStepIcon(tool.name));
    return { kind: 'tool', key: `m:${message.id}`, step: true, tool: { ...tool, name: stepVerb(api.i18n.t, tool.name, tool.state), ...(icon !== undefined ? { icon } : {}) } };
  }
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
    ...(open !== undefined ? { action: { id: 'open', label: open.label, run: () => void targets.openLine(open.id) } } : {}),
  };
}
