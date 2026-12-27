// i18n: catalog
/**
 * The turn's line as a node (req-848): a fold whose head is one quiet line —
 * at rest *Thought for 9 s · 4 steps* behind the chevron, while the turn runs the activity light, what she does now,
 * the step count and a clock that ticks (`data-clock-since`, the transcript's ticker) — and whose body is her thought
 * in the quiet ink, then one row per step. What the line says comes from `transcript-activity.ts`.
 */
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import { liveDoing, stepCount, thoughtDuration, type ActivityGroup } from './transcript-activity';
import { el, elapsedClock, type TranscriptDeps } from './transcript-dom';
import { chevron } from './transcript-parts';

/** What the node needs of the transcript that owns it. */
export interface ActivityNodeContext {
  readonly deps: Pick<TranscriptDeps, 't' | 'icon'>;
  readonly markdown: (text: string) => HTMLElement;
  readonly entryNode: (entry: TranscriptEntry) => HTMLElement;
  readonly fold: (key: string, openByDefault: boolean, summary: HTMLElement, body: HTMLElement, className: string) => HTMLDetailsElement;
}

/** `· 0:11` after the live line; the ticker rewrites it each second. */
export function clockText(since: number, now = Date.now()): string {
  return `· ${elapsedClock(now - since)}`;
}

/** The settled line: `Thought for 9s · skill Reports · 4 steps`, `Thought`, `2 steps`. */
export function settledLabel(t: TranscriptDeps['t'], group: ActivityGroup): string {
  const parts: string[] = [];
  if (group.thoughts.length > 0) {
    const duration = thoughtDuration(group);
    parts.push(duration === undefined ? t('transcript.turn.thought') : t('transcript.turn.thought_for', { time: duration }));
  }
  if (group.skills.length > 0) {
    parts.push(t('transcript.turn.skills', { count: group.skills.length, names: group.skills.join(', ') }));
  }
  const count = stepCount(group);
  if (count > 0) {
    parts.push(t('transcript.turn.steps', { count }));
  }
  return parts.join(' · ');
}

/** The live line's words before the clock: what she does now, then the step count. */
export function liveLabel(t: TranscriptDeps['t'], group: ActivityGroup): string {
  const doing = liveDoing(group) ?? t('transcript.turn.thinking');
  const count = stepCount(group);
  return count > 0 ? `${doing} · ${t('transcript.turn.steps', { count })}` : doing;
}

export function activityNode(ctx: ActivityNodeContext, group: ActivityGroup, since: number): HTMLElement {
  const { t } = ctx.deps;
  const summary = el('summary', 'tx-turn-head');
  if (group.live) {
    summary.append(el('span', 'tx-turn-led'));
  } else {
    summary.append(chevron(ctx.deps));
  }
  const label = el('span', 'tx-turn-label', group.live ? liveLabel(t, group) : settledLabel(t, group));
  summary.append(label);
  if (group.live) {
    const clock = el('span', 'tx-turn-clock', clockText(since));
    clock.dataset['clockSince'] = String(since);
    summary.append(clock);
  }
  const body = el('div', 'tx-turn-body');
  for (const thought of group.thoughts) {
    if (thought.text.trim() !== '') {
      const text = ctx.markdown(thought.text);
      text.classList.add('tx-turn-thought');
      body.append(text);
    }
  }
  for (const step of group.steps) {
    body.append(ctx.entryNode(step));
  }
  const details = ctx.fold(group.key, false, summary, body, 'tx-turn');
  details.dataset['txEntry'] = 'activity';
  details.toggleAttribute('data-live', group.live);
  return details;
}
